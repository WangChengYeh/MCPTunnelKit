package inapp

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type page func(request) (answer, error)

func (p page) Ask(text string) (string, error) {
	var r request
	if err := json.Unmarshal([]byte(text), &r); err != nil {
		return "", err
	}
	a, err := p(r)
	out, _ := json.Marshal(a)
	return string(out), err
}

func TestOneRequestIn(t *testing.T) {
	var got request
	s := httptest.NewServer(Handler(page(func(r request) (answer, error) {
		got = r
		return answer{201, map[string]string{"x-a": "b", "Content-Length": "999"}, "說好"}, nil
	})))
	defer s.Close()
	r, _ := http.NewRequest("POST", s.URL+"/oauth/token?a=1", strings.NewReader("body=1"))
	r.Header.Set("X-Forwarded-For", "6.6.6.6, 203.0.113.7")
	res, err := http.DefaultClient.Do(r)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(res.Body)
	if res.StatusCode != 201 || res.Header.Get("x-a") != "b" || string(body) != "說好" {
		t.Fatalf("%d %v %s", res.StatusCode, res.Header, body)
	}
	if got.Method != "POST" || got.URL != "/oauth/token?a=1" || got.Body != "body=1" || got.Place != "203.0.113.7" || got.Headers["host"] == "" {
		t.Fatalf("%+v", got)
	}
}

func TestTheAppIsNotReadyOrIsAskedTooMuch(t *testing.T) {
	s := httptest.NewServer(Handler(page(func(request) (answer, error) { return answer{}, errors.New("loading") })))
	defer s.Close()
	res, _ := http.Get(s.URL)
	if res.StatusCode != 503 || res.Header.Get("Retry-After") == "" {
		t.Fatal(res.StatusCode)
	}
	res, _ = http.Post(s.URL, "", strings.NewReader(strings.Repeat("a", 70000)))
	if res.StatusCode != 413 {
		t.Fatal(res.StatusCode)
	}
	if _, err := Open("", "", nil); err == nil {
		t.Fatal("opened without a token")
	}
}
