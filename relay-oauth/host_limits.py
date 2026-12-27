"""Connection guard extracted from Yoga2 report-server/server.py."""
import socket
import threading
import time
from http.server import ThreadingHTTPServer

class Host(ThreadingHTTPServer):
    """The host's connections (issue 2406): each has a time by which its first lines are here, and one by which all of it is done; so many together,
    and so many from one visitor. Without it, connections that said nothing were kept for ever, a thread each, till nobody else got in."""
    daemon_threads, request_queue_size = True, 64
    HEAD, WHOLE, TOGETHER, EACH = 20, 900, 300, 40   # seconds, seconds (a GLB over a slow line), connections, connections

    def __init__(self, *args, **more):
        self.guard, self.open = threading.Lock(), {}  # the socket → [until (None: the phone's line, which has its own watch), whose]
        super().__init__(*args, **more)

    def process_request(self, request, client_address):
        with self.guard:
            full = len(self.open) >= self.TOGETHER
            if not full:
                self.open[request] = [time.monotonic() + self.HEAD, None]
        if full:
            return self.shutdown_request(request)
        return super().process_request(request, client_address)

    def shutdown_request(self, request):
        with self.guard:
            self.open.pop(request, None)
        super().shutdown_request(request)

    def heard(self, request, whose):
        """Its first lines are here. False: this visitor has too many open already."""
        with self.guard:
            if request in self.open:
                self.open[request] = [time.monotonic() + self.WHOLE, whose]
            return sum(who == whose for _, who in self.open.values()) <= self.EACH

    def stays(self, request):
        with self.guard:
            if request in self.open:
                self.open[request][0] = None

    def service_actions(self):  # twice a second, from serve_forever
        now = time.monotonic()
        with self.guard:
            late = [request for request, (until, _) in self.open.items() if until is not None and until < now]
        for request in late:
            try:
                request.shutdown(socket.SHUT_RDWR)  # its thread reads the end, and lets it go
            except OSError:
                pass


