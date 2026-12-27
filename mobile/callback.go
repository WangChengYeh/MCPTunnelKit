package mobile

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
)

// This URL is only an identifier for the SDK transport. No listener, network
// request or DNS lookup occurs when the native callback is installed.
const callbackEndpoint = "http://127.0.0.1:1/mcp"

type callbackTransport struct{ handler LocalHandler }
type callbackRequest struct {
	Method  string            `json:"method"`
	Path    string            `json:"path"`
	Headers map[string]string `json:"headers"`
	Body    string            `json:"body"`
}
type callbackResponse struct {
	Status  int               `json:"status"`
	Type    string            `json:"type"`
	Body    string            `json:"body"`
	Headers map[string]string `json:"headers"`
}

func (t *callbackTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.String() != callbackEndpoint {
		return nil, errors.New("callback_endpoint_mismatch")
	}
	if err := r.Context().Err(); err != nil {
		return nil, err
	}
	// Yoga2's in-process dispatcher supports POST and stateless JSON only.
	if r.Method != http.MethodPost {
		return &http.Response{StatusCode: 405, Header: http.Header{"Allow": []string{"POST"}}, Body: io.NopCloser(strings.NewReader("")), Request: r}, nil
	}
	defer r.Body.Close()
	body, err := io.ReadAll(io.LimitReader(r.Body, 512*1024+1))
	if err != nil || len(body) > 512*1024 {
		return nil, errors.New("callback_invalid_body")
	}
	headers := map[string]string{}
	for _, k := range []string{"Content-Type", "Accept", "Mcp-Protocol-Version", "Mcp-Method", "Mcp-Name", "Mcp-Session-Id"} {
		if v := r.Header.Get(k); v != "" {
			headers[strings.ToLower(k)] = v
		}
	}
	request, err := json.Marshal(callbackRequest{r.Method, "/mcp", headers, string(body)})
	if err != nil {
		return nil, err
	}
	// Never asked again when a side-effecting operation's outcome is uncertain.
	// The person may stop while the app still works on it (a page in the
	// background may never answer): then nobody waits for it, and its answer is
	// dropped. The native handler is bounded, so the goroutine ends.
	type handled struct {
		answer string
		err    error
	}
	done := make(chan handled, 1)
	go func() {
		answer, err := t.handler.Handle(string(request))
		done <- handled{answer, err}
	}()
	var answer string
	select {
	case <-r.Context().Done():
		return nil, r.Context().Err()
	case got := <-done:
		if got.err != nil {
			return nil, errors.New("callback_failed")
		}
		answer = got.answer
	}
	var data callbackResponse
	if len(answer) > 8*1024*1024 || json.Unmarshal([]byte(answer), &data) != nil || data.Status < 200 || data.Status > 599 {
		return nil, errors.New("callback_invalid_response")
	}
	h := http.Header{}
	if data.Type != "" && !strings.ContainsAny(data.Type, "\r\n") {
		h.Set("Content-Type", data.Type)
	}
	// No arbitrary response headers, redirect, cookies or auth.
	return &http.Response{StatusCode: data.Status, Header: h, Body: io.NopCloser(bytes.NewReader([]byte(data.Body))), Request: r}, nil
}
