package app

// Full-screen settings page (F2), in the spirit of a trading terminal's
// configuration screen: every setting the backend snapshot carries, grouped
// by section. Launch-time settings (scan mode, budget, turns, scope, model)
// are editable before a scan starts via the setup.* commands; everything
// else is live run state shown read-only.

import (
	"fmt"
	"sort"
	"strings"

	tea "github.com/charmbracelet/bubbletea"
	"github.com/charmbracelet/lipgloss"
)

type settingKind int

const (
	settingNone settingKind = iota
	settingModel
	settingScanMode
	settingBudget
	settingTurns
	settingScope
)

type settingRow struct {
	label string
	value string
	kind  settingKind
}

type settingSection struct {
	title string
	rows  []settingRow
}

var scanModeCycle = []string{"quick", "standard", "deep"}
var scopeModeCycle = []string{"auto", "diff", "full"}
var budgetPresets = []float64{0, 1, 2, 5, 10, 20, 50} // 0 means unlimited (null)

func cycleValue(list []string, current string, dir int) string {
	idx := 0
	for i, v := range list {
		if v == current {
			idx = i
			break
		}
	}
	idx = (idx + dir + len(list)) % len(list)
	return list[idx]
}

func budgetLabel(value *float64) string {
	if value == nil {
		return "unlimited"
	}
	return fmt.Sprintf("$%.2f", *value)
}

func (m Model) settingsSections() []settingSection {
	targets := strings.Join(m.snapshot.Targets, ", ")
	if targets == "" {
		targets = "— (working dir will be offered)"
	}
	yesNo := func(b bool) string {
		if b {
			return "yes"
		}
		return "no"
	}
	sections := []settingSection{
		{"SCAN", []settingRow{
			{"Scan state", valueOr(m.snapshot.ScanState, "—"), settingNone},
			{"Setup mode", yesNo(m.snapshot.SetupMode), settingNone},
			{"Scan started", yesNo(m.snapshot.ScanStarted), settingNone},
			{"Targets", targets, settingNone},
			{"Target count", fmt.Sprint(m.snapshot.TargetCount), settingNone},
			{"Working directory", valueOr(m.snapshot.WorkingDir, "—"), settingNone},
			{"Pending mount", valueOr(m.snapshot.PendingMount, "—"), settingNone},
			{"Instruction", valueOr(m.snapshot.Instruction, "—"), settingNone},
		}},
		{"EXECUTION (launch-time)", []settingRow{
			{"Scan mode", valueOr(m.snapshot.ScanMode, "deep"), settingScanMode},
			{"Max budget USD", budgetLabel(m.snapshot.MaxBudgetUSD), settingBudget},
			{"Max turns", fmt.Sprint(m.snapshot.MaxTurns), settingTurns},
			{"Scope mode", valueOr(m.snapshot.ScopeMode, "auto"), settingScope},
			{"Diff base", valueOr(m.snapshot.DiffBase, "—"), settingNone},
		}},
		{"MODEL", []settingRow{
			{"Model", valueOr(m.snapshot.Model, "—"), settingModel},
			{"Subscription (ChatGPT)", yesNo(m.snapshot.Subscription), settingNone},
			{"Caido URL", valueOr(m.snapshot.CaidoURL, "—"), settingNone},
		}},
	}

	// Usage: every scalar the backend reports, sorted by key.
	usageKeys := make([]string, 0, len(m.snapshot.Usage))
	for k := range m.snapshot.Usage {
		usageKeys = append(usageKeys, k)
	}
	sort.Strings(usageKeys)
	var usageRows []settingRow
	for _, k := range usageKeys {
		if v := numberValue(m.snapshot.Usage[k]); v != 0 {
			usageRows = append(usageRows, settingRow{k, formatCount(v), settingNone})
		} else if f := floatValue(m.snapshot.Usage[k]); f != 0 {
			usageRows = append(usageRows, settingRow{k, fmt.Sprintf("%.4g", f), settingNone})
		}
	}
	if len(usageRows) == 0 {
		usageRows = []settingRow{{"Usage", "no usage yet", settingNone}}
	}
	sections = append(sections, settingSection{"USAGE", usageRows})

	critical, high, medium, low := m.severityCounts()
	agentStatus := map[string]int{}
	for _, agent := range m.snapshot.Agents {
		agentStatus[agent.Status]++
	}
	statusParts := make([]string, 0, len(agentStatus))
	for status, n := range agentStatus {
		statusParts = append(statusParts, fmt.Sprintf("%s:%d", status, n))
	}
	sort.Strings(statusParts)
	sections = append(sections, settingSection{"FINDINGS & AGENTS", []settingRow{
		{"Findings total", fmt.Sprint(critical + high + medium + low), settingNone},
		{"By severity", fmt.Sprintf("critical:%d high:%d medium:%d low:%d", critical, high, medium, low), settingNone},
		{"Agents total", fmt.Sprint(len(m.snapshot.Agents)), settingNone},
		{"Agents by status", valueOr(strings.Join(statusParts, " · "), "—"), settingNone},
	}})

	approvalRows := []settingRow{
		{"Pending approvals", fmt.Sprint(m.snapshot.PendingApprovalCount), settingNone},
		{"On approval timeout", valueOr(m.snapshot.ApprovalOnTimeout, "—"), settingNone},
	}
	for _, approval := range m.snapshot.PendingApprovals {
		label := approval.AgentName
		if label == "" {
			label = approval.AgentID
		}
		approvalRows = append(approvalRows, settingRow{"Pending " + label, approval.Tool, settingNone})
	}
	sections = append(sections, settingSection{"APPROVALS", approvalRows})

	viewerURL := "—"
	if m.snapshot.ViewerURL != nil && *m.snapshot.ViewerURL != "" {
		viewerURL = *m.snapshot.ViewerURL
	}
	sections = append(sections, settingSection{"VIEWER", []settingRow{
		{"Browser viewer", valueOr(m.snapshot.ViewerStatus, "idle"), settingNone},
		{"Viewer URL", viewerURL, settingNone},
	}})

	var mcpRows []settingRow
	for _, conn := range m.snapshot.Connections {
		state := fmt.Sprintf("%d tools", conn.ToolCount)
		if conn.Dead {
			state = "offline"
		}
		mcpRows = append(mcpRows, settingRow{conn.Name, state, settingNone})
	}
	if len(mcpRows) == 0 {
		mcpRows = []settingRow{{"MCP connections", "none", settingNone}}
	}
	sections = append(sections, settingSection{"MCP CONNECTIONS", mcpRows})

	errText := "—"
	if m.snapshot.Error != nil && *m.snapshot.Error != "" {
		errText = *m.snapshot.Error
	}
	sections = append(sections, settingSection{"APP", []settingRow{
		{"Version", "v" + appVersion, settingNone},
		{"Error", errText, settingNone},
		{"Projection truncated", yesNo(m.snapshot.ProjectionTruncated), settingNone},
	}})
	return sections
}

func valueOr(v, fallback string) string {
	if strings.TrimSpace(v) == "" {
		return fallback
	}
	return v
}

func (m Model) selectableSettings() []settingRow {
	var rows []settingRow
	for _, section := range m.settingsSections() {
		for _, row := range section.rows {
			if row.kind != settingNone {
				rows = append(rows, row)
			}
		}
	}
	return rows
}

func (m *Model) adjustSetting(dir int) tea.Cmd {
	rows := m.selectableSettings()
	if m.settingsCursor < 0 || m.settingsCursor >= len(rows) {
		return nil
	}
	if !m.snapshot.SetupMode {
		return m.showToast("Settings are locked once the scan starts")
	}
	row := rows[m.settingsCursor]
	switch row.kind {
	case settingScanMode:
		next := cycleValue(scanModeCycle, valueOr(m.snapshot.ScanMode, "deep"), dir)
		return send(m.client, "setup.set_scan_mode", map[string]any{"scan_mode": next})
	case settingScope:
		next := cycleValue(scopeModeCycle, valueOr(m.snapshot.ScopeMode, "auto"), dir)
		return send(m.client, "setup.set_scope_mode", map[string]any{"scope_mode": next})
	case settingBudget:
		current := 0.0
		if m.snapshot.MaxBudgetUSD != nil {
			current = *m.snapshot.MaxBudgetUSD
		}
		idx := 0
		best := 1e18
		for i, preset := range budgetPresets {
			if d := absFloat(preset - current); d < best {
				best, idx = d, i
			}
		}
		idx = (idx + dir + len(budgetPresets)) % len(budgetPresets)
		preset := budgetPresets[idx]
		var payload map[string]any
		if preset == 0 {
			payload = map[string]any{"max_budget_usd": nil}
		} else {
			payload = map[string]any{"max_budget_usd": preset}
		}
		return send(m.client, "setup.set_max_budget", payload)
	case settingTurns:
		next := m.snapshot.MaxTurns + dir*10
		if next < 10 {
			next = 10
		}
		return send(m.client, "setup.set_max_turns", map[string]any{"max_turns": next})
	case settingModel:
		return send(m.client, "setup.list_models", map[string]any{})
	}
	return nil
}

func absFloat(v float64) float64 {
	if v < 0 {
		return -v
	}
	return v
}

func (m *Model) updateSettings(key tea.KeyMsg) (tea.Model, tea.Cmd) {
	rows := m.selectableSettings()
	switch key.String() {
	case "esc", "f2":
		m.showSettings = false
		return *m, nil
	case "up", "k":
		if m.settingsCursor > 0 {
			m.settingsCursor--
		}
	case "down", "j":
		if m.settingsCursor < len(rows)-1 {
			m.settingsCursor++
		}
	case "left", "h":
		if cmd := m.adjustSetting(-1); cmd != nil {
			return *m, cmd
		}
	case "right", "l":
		if cmd := m.adjustSetting(1); cmd != nil {
			return *m, cmd
		}
	case "enter":
		if cmd := m.adjustSetting(1); cmd != nil {
			return *m, cmd
		}
	case "m":
		if !m.snapshot.SetupMode {
			return *m, m.showToast("Model can only change before launch")
		}
		return *m, send(m.client, "setup.list_models", map[string]any{})
	}
	return *m, nil
}

func (m Model) settingsView() string {
	width := max(20, m.width)
	innerW := max(1, width-4)
	labelW := 26

	var lines []string
	selectableIdx := -1
	cursorLine := -1
	for _, section := range m.settingsSections() {
		lines = append(lines, lipgloss.NewStyle().Bold(true).Foreground(red).Render("▸ "+section.title))
		for _, row := range section.rows {
			marker := "  "
			hint := ""
			if row.kind != settingNone {
				selectableIdx++
				if selectableIdx == m.settingsCursor {
					marker = "▶ "
					cursorLine = len(lines)
				}
				switch row.kind {
				case settingModel:
					hint = "  enter: pick model"
				default:
					hint = "  ←/→ change"
				}
			}
			label := lipgloss.NewStyle().Foreground(dim).Render(row.label)
			value := lipgloss.NewStyle().Foreground(textColor).Render(row.value)
			line := marker + label + strings.Repeat(" ", max(1, labelW-lipgloss.Width(label))) + value
			if hint != "" {
				line += lipgloss.NewStyle().Foreground(dim).Render(hint)
			}
			lines = append(lines, truncate(line, innerW))
		}
		lines = append(lines, "")
	}

	bodyRows := max(1, m.height-5)
	start := 0
	if cursorLine >= bodyRows {
		start = cursorLine - bodyRows + 1
	}
	if start > max(0, len(lines)-bodyRows) {
		start = max(0, len(lines)-bodyRows)
	}
	end := min(len(lines), start+bodyRows)
	body := fixedPanelBody(strings.Join(lines[start:end], "\n"), innerW, bodyRows)

	header := lipgloss.NewStyle().Bold(true).Foreground(white).Render("▓ ARCX SETTINGS") +
		lipgloss.NewStyle().Foreground(dim).Render("  all settings · F2/Esc close · ↑↓ move · ←→ change · enter pick model")
	hintLine := lipgloss.NewStyle().Foreground(red).Render("● ") +
		lipgloss.NewStyle().Foreground(dim).Render("launch-time settings are editable before the scan starts; the rest is live run state")
	content := truncate(header, innerW) + "\n" + truncate(hintLine, innerW) + "\n" + body
	return lipgloss.NewStyle().Width(width-2).Height(m.height-2).
		Border(lipgloss.RoundedBorder()).BorderForeground(green).Padding(0, 1).Render(content)
}
