package mobile

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type handlerFunc func(string) (string, error)

func (f handlerFunc) Handle(s string) (string, error) { return f(s) }

func TestInProcessDispatcher(t *testing.T) {
	var count atomic.Int32
	local := mcp.NewServer(&mcp.Implementation{Name: "yoga-dispatch-test", Version: "1"}, &mcp.ServerOptions{Logger: silentLogger})
	local.AddTool(&mcp.Tool{Name: "get_state", InputSchema: map[string]any{"type": "object"}}, func(context.Context, *mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		count.Add(1)
		return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: "ready"}}}, nil
	})
	h := mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return local }, &mcp.StreamableHTTPOptions{Stateless: true, JSONResponse: true, Logger: silentLogger})
	native := handlerFunc(func(raw string) (string, error) {
		var req callbackRequest
		if err := json.Unmarshal([]byte(raw), &req); err != nil {
			return "", err
		}
		if req.Method != "POST" || req.Path != "/mcp" || req.Headers["authorization"] != "" {
			t.Fatal("unexpected callback")
		}
		request := httptest.NewRequest(req.Method, callbackEndpoint, strings.NewReader(req.Body))
		for k, v := range req.Headers {
			request.Header.Set(k, v)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, request)
		answer, _ := json.Marshal(callbackResponse{Status: w.Code, Type: w.Header().Get("Content-Type"), Body: w.Body.String()})
		return string(answer), nil
	})
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	client := mcp.NewClient(&mcp.Implementation{Name: "client", Version: "1"}, &mcp.ClientOptions{Logger: silentLogger})
	session, err := client.Connect(ctx, &mcp.StreamableClientTransport{Endpoint: callbackEndpoint, HTTPClient: &http.Client{Transport: &callbackTransport{handler: native}}, DisableStandaloneSSE: true, MaxRetries: -1}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer session.Close()
	proxy, err := bridgeServer(ctx, session, []string{"get_state"})
	if err != nil {
		t.Fatal(err)
	}
	a, b := mcp.NewInMemoryTransports()
	ss, err := proxy.Connect(ctx, a, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer ss.Close()
	cloud, err := client.Connect(ctx, b, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer cloud.Close()
	for i := 0; i < 3; i++ {
		result, err := cloud.CallTool(ctx, &mcp.CallToolParams{Name: "get_state", Arguments: map[string]any{}})
		if err != nil || result.IsError {
			t.Fatalf("call %d failed: %v %v", i, err, result)
		}
	}
	if count.Load() != 3 {
		t.Fatal("wrong dispatch count")
	}
}
