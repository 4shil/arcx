package app

import (
	"strings"
	"testing"

	tea "github.com/charmbracelet/bubbletea"
	"github.com/charmbracelet/x/ansi"
)

func TestSettingsPageShowsAllSections(t *testing.T) {
	model := dashboardTestModel()
	model.height = 80 // tall enough to show every section without scrolling
	model.showSettings = true
	view := ansi.Strip(model.View())
	for _, want := range []string{
		"ARCX SETTINGS", "SCAN", "EXECUTION", "MODEL", "USAGE", "FINDINGS & AGENTS",
		"APPROVALS", "VIEWER", "MCP CONNECTIONS", "APP",
		"Scan mode", "Max budget USD", "Max turns", "Scope mode",
		"Working directory", "Caido URL", "Version",
	} {
		if !strings.Contains(view, want) {
			t.Fatalf("settings page missing %q:\n%s", want, view)
		}
	}
	if got := strings.Count(view, "\n") + 1; got != model.height {
		t.Fatalf("settings frame height = %d, want %d:\n%s", got, model.height, view)
	}
}

func TestF2TogglesSettingsPage(t *testing.T) {
	model := dashboardTestModel()
	updated, _ := model.updateMain(tea.KeyMsg{Type: tea.KeyF2})
	model = updated.(Model)
	if !model.showSettings {
		t.Fatal("F2 did not open settings")
	}
	updated, _ = model.updateMain(tea.KeyMsg{Type: tea.KeyF2})
	model = updated.(Model)
	if model.showSettings {
		t.Fatal("second F2 did not close settings")
	}
}

func TestSettingsRightCyclesScanModeInSetup(t *testing.T) {
	model, connection := newCommandTestModel(t)
	model.showSplash = false
	model.width, model.height = 130, 35
	model.snapshot.SetupMode = true
	model.snapshot.ScanMode = "deep"
	model.showSettings = true
	model.settingsCursor = 0 // first selectable row is Scan mode

	updated, cmd := model.updateMain(tea.KeyMsg{Type: tea.KeyRight})
	result := updated.(Model)
	if cmd == nil {
		t.Fatal("right arrow on Scan mode produced no command")
	}
	types := commandTypes(drainCommands(t, cmd, connection))
	if !contains(types, "setup.set_scan_mode") {
		t.Fatalf("expected setup.set_scan_mode command, got %v", types)
	}
	_ = result
}

func TestSettingsLockedAfterLaunch(t *testing.T) {
	model, _ := newCommandTestModel(t)
	model.showSplash = false
	model.width, model.height = 130, 35
	model.snapshot.SetupMode = false
	model.snapshot.ScanMode = "deep"
	model.showSettings = true

	updated, _ := model.updateMain(tea.KeyMsg{Type: tea.KeyRight})
	result := updated.(Model)
	if result.toast == "" {
		t.Fatal("adjusting a setting after launch should toast that it is locked")
	}
}

func TestSanitizeInputStripsDARelease(t *testing.T) {
	model := New(nil)
	model.input.SetValue("[?61;4;6;7;14;21;22;23;24;28;32;42;52c")
	model.sanitizeInput()
	if got := model.input.Value(); got != "" {
		t.Fatalf("DA1 leak survived sanitize: %q", got)
	}
	model.input.SetValue("hello [?62;52;cworld")
	model.sanitizeInput()
	if got := model.input.Value(); got != "hello world" {
		t.Fatalf("surrounding prompt text damaged: %q", got)
	}
}
