package mobile

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/openai/tunnel-client/testsupport/mocktunnelservice"
)

const madeUpTunnel, madeUpKey = "tunnel_0123456789abcdef0123456789abcdef", "made-up-not-a-real-key"

// The app's end: what window.__yoga2Remote.handle answers, made up.
type madeUpApp struct {
	mu    sync.Mutex
	tools []string
}

func (a *madeUpApp) Handle(request string) (string, error) {
	var asked struct{ Method, Path, Body string }
	var rpc struct {
		ID     json.RawMessage `json:"id"`
		Method string          `json:"method"`
		Params struct {
			Name string `json:"name"`
		} `json:"params"`
	}
	if err := json.Unmarshal([]byte(request), &asked); err != nil {
		return "", err
	}
	_ = json.Unmarshal([]byte(asked.Body), &rpc)
	result := `{}`
	switch rpc.Method {
	case "initialize":
		result = `{"protocolVersion":"2025-06-18","capabilities":{"tools":{}},"serverInfo":{"name":"made-up","version":"1"}}`
	case "tools/list":
		result = `{"tools":[{"name":"get_state","inputSchema":{"type":"object"}},{"name":"camera_picture","inputSchema":{"type":"object"}}]}`
	case "tools/call":
		a.mu.Lock()
		a.tools = append(a.tools, rpc.Params.Name)
		a.mu.Unlock()
		result = `{"content":[{"type":"text","text":"in the town"}]}`
	}
	if len(rpc.ID) == 0 {
		answer, _ := json.Marshal(callbackResponse{Status: 202, Type: "application/json"})
		return string(answer), nil
	}
	answer, _ := json.Marshal(callbackResponse{Status: 200, Type: "application/json", Body: `{"jsonrpc":"2.0","id":` + string(rpc.ID) + `,"result":` + result + `}`})
	return string(answer), nil
}

func call(id, tool string, assert func(testing.TB, string)) mocktunnelservice.CommandResponse {
	return mocktunnelservice.CommandResponse{
		Command: mocktunnelservice.NewCommand(id, json.RawMessage(`{"jsonrpc":"2.0","id":"`+id+`","method":"tools/call","params":{"name":"`+tool+`","arguments":{}}}`), nil),
		ExpectedResponses: []mocktunnelservice.ExpectedResponse{{RequestID: id, Assert: func(tb testing.TB, r mocktunnelservice.ReceivedResponse) {
			assert(tb, string(r.JSONResponse))
		}}},
	}
}

func phase(t *testing.T, c *Client, want string) state {
	t.Helper()
	for end := time.Now().Add(15 * time.Second); time.Now().Before(end); time.Sleep(10 * time.Millisecond) {
		var s state
		if err := json.Unmarshal([]byte(c.StatusJSON()), &s); err != nil {
			t.Fatal(err)
		}
		if s.Phase == want {
			return s
		}
	}
	t.Fatalf("never %s: %s", want, c.StatusJSON())
	return state{}
}

// The whole way with OpenAI's own runtime, against a control plane on this computer: asked from the cloud, answered by the app, and a tool that the
// person did not allow never reaches it.
func TestWholeWayThroughTheOfficialRuntime(t *testing.T) {
	cloud := mocktunnelservice.NewMockTunnelService(
		mocktunnelservice.WithAPIKey(madeUpKey), mocktunnelservice.WithTunnelID(madeUpTunnel), mocktunnelservice.WithInitializationPhaseCommandsWithoutSessionHeaders(),
		mocktunnelservice.WithCommandResponses(
			call("allowed", "get_state", func(tb testing.TB, body string) {
				if !strings.Contains(body, "in the town") {
					tb.Errorf("allowed: %s", body)
				}
			}),
			call("not-allowed", "camera_picture", func(tb testing.TB, body string) {
				if strings.Contains(body, "in the town") || !strings.Contains(body, "error") {
					tb.Errorf("not allowed: %s", body)
				}
			}),
		),
	)
	cloud.Start(t)
	app, c := &madeUpApp{}, NewClient()
	cfg, err := parseConfig(madeUpTunnel, madeUpKey, "", callbackEndpoint, "", `["get_state"]`)
	if err != nil {
		t.Fatal(err)
	}
	cfg.handler, cfg.controlPlane = app, cloud.BaseURL().String()
	if err := c.start(cfg); err != nil {
		t.Fatal(err)
	}
	if !phase(t, c, "ready").FirstPollSucceeded {
		t.Fatal("ready before the first poll")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if err := cloud.WaitForResponses(ctx, 4); err != nil {
		t.Fatal(err)
	}
	if err := c.start(cfg); err == nil {
		t.Fatal("two at once")
	}
	c.Stop()
	phase(t, c, "stopped")
	if err := cloud.WaitForNoActivePollRequests(ctx, func(mocktunnelservice.IncomingHTTPRequest) bool { return true }); err != nil {
		t.Fatal(err)
	}
	app.mu.Lock()
	defer app.mu.Unlock()
	if len(app.tools) != 1 || app.tools[0] != "get_state" {
		t.Fatalf("the app was asked %v", app.tools)
	}
}
