// Package inapp is the native part of the experiment: it takes an AI's https request at the person's own ngrok address and hands it to the app, one at
// a time per question. It listens to nothing on the phone's own network, and reads nothing of what passes.
package inapp

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"golang.ngrok.com/ngrok/v2"
)

// Page is the app: experiments/in-app/home.mjs ask(), as JSON in and JSON out. Called off the main thread; it answers within 30 seconds.
type Page interface {
	Ask(requestJSON string) (string, error)
}

type request struct {
	Method  string            `json:"method"`
	URL     string            `json:"url"`
	Headers map[string]string `json:"headers"`
	Body    string            `json:"body"`
	Place   string            `json:"place"`
}
type answer struct {
	Status  int               `json:"status"`
	Headers map[string]string `json:"headers"`
	Body    string            `json:"body"`
}

// Handler is one request of the way: everything but who listens.
func Handler(page Page) http.Handler {
	room := make(chan struct{}, 16)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case room <- struct{}{}:
			defer func() { <-room }()
		default:
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		body, err := io.ReadAll(io.LimitReader(r.Body, 64<<10+1))
		if err != nil || len(body) > 64<<10 {
			w.WriteHeader(http.StatusRequestEntityTooLarge)
			return
		}
		headers := map[string]string{"host": r.Host}
		for k, v := range r.Header {
			headers[strings.ToLower(k)] = strings.Join(v, ", ")
		}
		place := headers["x-forwarded-for"]
		if place = strings.TrimSpace(place[strings.LastIndex(place, ",")+1:]); place == "" {
			place, _, _ = net.SplitHostPort(r.RemoteAddr)
		}
		asked, _ := json.Marshal(request{r.Method, r.URL.RequestURI(), headers, string(body), place})
		said, err := page.Ask(string(asked))
		var a answer
		if err != nil || json.Unmarshal([]byte(said), &a) != nil || a.Status < 200 || a.Status > 599 {
			w.Header().Set("Retry-After", "10")
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		for k, v := range a.Headers {
			if !strings.EqualFold(k, "content-length") {
				w.Header().Set(k, v)
			}
		}
		w.WriteHeader(a.Status)
		_, _ = io.WriteString(w, a.Body)
	})
}

// Line is one address, while the app keeps it open.
type Line struct {
	mu     sync.Mutex
	url    string
	server *http.Server
	agent  ngrok.Agent
}

// Open: token is the person's own ngrok authtoken, url the address from last time or "" the first time.
func Open(token, url string, page Page) (*Line, error) {
	if token == "" || page == nil {
		return nil, errors.New("token_and_page_required")
	}
	agent, err := ngrok.NewAgent(ngrok.WithAuthtoken(token))
	if err != nil {
		return nil, errors.New("ngrok_settings")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	var options []ngrok.EndpointOption
	if url != "" {
		options = append(options, ngrok.WithURL(url))
	}
	listener, err := agent.Listen(ctx, options...)
	if err != nil {
		_ = agent.Disconnect()
		return nil, errors.New("ngrok_refused_or_offline")
	}
	line := &Line{url: listener.URL().String(), agent: agent, server: &http.Server{Handler: Handler(page), ReadHeaderTimeout: 10 * time.Second, WriteTimeout: 40 * time.Second}}
	go func() { _ = line.server.Serve(listener) }()
	return line, nil
}

func (l *Line) URL() string { return l.url }

func (l *Line) Close() {
	l.mu.Lock()
	defer l.mu.Unlock()
	_ = l.server.Close()
	_ = l.agent.Disconnect()
}
