package app

import (
	"strings"
	"testing"

	tea "github.com/charmbracelet/bubbletea"
	"github.com/charmbracelet/x/ansi"

	"github.com/usestrix/strix/tui/internal/protocol"
)

func dashboardTestModel() Model {
	model := New(nil)
	model.width, model.height = 150, 35
	model.showSplash = false
	model.ready = true
	model.snapshot = protocol.Snapshot{
		ScanState: "running",
		Targets:   []string{"https://example.com"},
		Model:     "openai/test-model",
		Usage:     map[string]any{"total_tokens": float64(42000), "cost": 1.5},
		Agents: []protocol.Agent{
			{ID: "one", Name: "Root Agent", Status: "running"},
			{ID: "two", Name: "Recon", Status: "waiting"},
		},
		Events: []protocol.Event{
			{ID: "1", AgentID: "one", Type: "tool", Timestamp: "2026-01-01T00:00:00Z", Data: map[string]any{"tool_name": "exec_command", "status": "running"}},
			{ID: "2", AgentID: "one", Type: "chat", Timestamp: "2026-01-01T00:00:30Z", Data: map[string]any{"role": "assistant", "content": "scanning now"}},
		},
		Vulnerabilities: []map[string]any{
			{"title": "SQL injection", "severity": "critical"},
			{"title": "XSS", "severity": "high"},
		},
	}
	model.resizeViewport()
	return model
}

func TestDashboardModeShowsTerminalPanels(t *testing.T) {
	model := dashboardTestModel()
	view := ansi.Strip(model.View())
	for _, want := range []string{
		"ARCX TERMINAL", "FINDINGS 2", "AGENTS 2", "ACTIVITY", "SEVERITY / RISK",
		"EVENT TAPE", "AGENT CONSOLE", "exec_command", "scanning now",
	} {
		if !strings.Contains(view, want) {
			t.Fatalf("dashboard view missing %q:\n%s", want, view)
		}
	}
	if got := strings.Count(view, "\n") + 1; got != model.height {
		t.Fatalf("dashboard frame height = %d, want %d:\n%s", got, model.height, view)
	}
}

func TestCtrlDTogglesDashboardMode(t *testing.T) {
	model := dashboardTestModel()
	updated, _ := model.updateMain(tea.KeyMsg{Type: tea.KeyCtrlD})
	model = updated.(Model)
	if model.dashMode {
		t.Fatal("ctrl+d did not leave dashboard mode")
	}
	if view := ansi.Strip(model.View()); strings.Contains(view, "ARCX TERMINAL") {
		t.Fatalf("chat mode still shows the ticker:\n%s", view)
	}
	updated, _ = model.updateMain(tea.KeyMsg{Type: tea.KeyCtrlD})
	model = updated.(Model)
	if !model.dashMode {
		t.Fatal("second ctrl+d did not return to dashboard mode")
	}
}

func TestDashModeFallsBackOnShortTerminal(t *testing.T) {
	model := dashboardTestModel()
	model.height = 12
	model.resizeViewport()
	if model.dashActive() {
		t.Fatal("dashboard must not activate on a short terminal")
	}
	if view := ansi.Strip(model.View()); strings.Contains(view, "ARCX TERMINAL") {
		t.Fatalf("short terminal still shows the ticker:\n%s", view)
	}
}
