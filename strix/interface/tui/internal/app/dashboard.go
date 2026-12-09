package app

// FinceptTerminal-style dashboard mode.
//
// The scan screen used to be a chat trace with a sidebar. In dashboard mode
// (the default) the same data is laid out like a trading terminal: a ticker
// bar and KPI strip on top, then a dense panel grid — activity sparkline and
// top tools, severity/risk, and a scrolling event tape — with the selected
// agent's transcript demoted to one console panel. Press ctrl+d (or d outside
// the composer) to flip back to the full-height chat trace.

import (
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/charmbracelet/lipgloss"
	"github.com/charmbracelet/x/ansi"
	"github.com/usestrix/strix/tui/internal/protocol"
	"github.com/usestrix/strix/tui/internal/render"
)

const dashMinHeight = 18

func (m Model) dashActive() bool {
	return m.dashMode && !m.snapshot.SetupMode && m.height >= dashMinHeight
}

// dashHeaderRows is the ticker + KPI strip above the pane in dashboard mode.
func (m Model) dashHeaderRows() int {
	if m.dashActive() {
		return 2
	}
	return 0
}

// dashGridRows splits the pane's inner height between the widget grid and the
// agent console. The console always keeps at least six rows.
func dashGridRows(innerHeight int) int {
	grid := innerHeight / 2
	grid = max(6, min(grid, max(6, innerHeight-6)))
	return min(grid, innerHeight)
}

func padRight(s string, width int) string {
	gap := width - ansi.StringWidth(s)
	if gap <= 0 {
		return ansi.Truncate(s, width, "")
	}
	return s + strings.Repeat(" ", gap)
}

func (m Model) agentName(id string) string {
	for _, agent := range m.snapshot.Agents {
		if agent.ID == id {
			return agent.Name
		}
	}
	return "agent"
}

func (m Model) severityCounts() (critical, high, medium, low int) {
	for _, vuln := range m.snapshot.Vulnerabilities {
		switch strings.ToLower(render.StringValue(vuln["severity"])) {
		case "critical":
			critical++
		case "high":
			high++
		case "medium":
			medium++
		default:
			low++
		}
	}
	return
}

func (m Model) riskScore() int {
	critical, high, medium, low := m.severityCounts()
	return min(100, critical*10+high*7+medium*4+low*2)
}

func riskGauge(score, width int) string {
	filled := score * width / 100
	color := green
	if score >= 50 {
		color = red
	} else if score >= 25 {
		color = amber
	}
	bar := lipgloss.NewStyle().Foreground(color).Render(strings.Repeat("█", filled)) +
		lipgloss.NewStyle().Foreground(dark).Render(strings.Repeat("░", max(0, width-filled)))
	return bar
}

type toolStat struct {
	name    string
	calls   int
	running int
}

func (m Model) toolStats() []toolStat {
	stats := map[string]*toolStat{}
	for _, event := range m.snapshot.Events {
		if event.Type != "tool" {
			continue
		}
		name := render.StringValue(event.Data["tool_name"])
		if name == "" {
			name = "tool"
		}
		st := stats[name]
		if st == nil {
			st = &toolStat{name: name}
			stats[name] = st
		}
		st.calls++
		if render.StringValue(event.Data["status"]) == "running" {
			st.running++
		}
	}
	out := make([]toolStat, 0, len(stats))
	for _, st := range stats {
		out = append(out, *st)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].calls > out[j].calls })
	return out
}

func parseEventTime(ts string) time.Time {
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339, "2006-01-02T15:04:05"} {
		if t, err := time.Parse(layout, ts); err == nil {
			return t
		}
	}
	return time.Time{}
}

func (m Model) eventTimeRange() (first, last time.Time) {
	for _, event := range m.snapshot.Events {
		t := parseEventTime(event.Timestamp)
		if t.IsZero() {
			continue
		}
		if first.IsZero() || t.Before(first) {
			first = t
		}
		if t.After(last) {
			last = t
		}
	}
	return
}

func (m Model) elapsed() time.Duration {
	first, last := m.eventTimeRange()
	if first.IsZero() {
		return 0
	}
	end := last
	running := false
	for _, agent := range m.snapshot.Agents {
		if agent.Status == "running" || agent.Status == "waiting" {
			running = true
		}
	}
	if running {
		end = time.Now()
	}
	if end.Before(first) {
		return 0
	}
	return end.Sub(first)
}

func fmtElapsed(d time.Duration) string {
	if d <= 0 {
		return "—"
	}
	secs := int(d.Seconds())
	if secs < 60 {
		return fmt.Sprintf("%ds", secs)
	}
	if secs < 3600 {
		return fmt.Sprintf("%dm %02ds", secs/60, secs%60)
	}
	return fmt.Sprintf("%dh %02dm", secs/3600, (secs%3600)/60)
}

// activitySparkline buckets events into 30s windows and renders block chars.
func (m Model) activitySparkline(width int) string {
	if width <= 0 || len(m.snapshot.Events) == 0 {
		return lipgloss.NewStyle().Foreground(dim).Render("no activity yet")
	}
	buckets := map[int64]int{}
	var maxBucket int64
	var minBucket int64
	first := true
	for _, event := range m.snapshot.Events {
		t := parseEventTime(event.Timestamp)
		if t.IsZero() {
			continue
		}
		b := t.Unix() / 30
		buckets[b]++
		if first || b < minBucket {
			minBucket = b
		}
		if first || b > maxBucket {
			maxBucket = b
		}
		first = false
	}
	if first {
		return lipgloss.NewStyle().Foreground(dim).Render("no activity yet")
	}
	span := int(maxBucket-minBucket) + 1
	if span > width {
		minBucket = maxBucket - int64(width) + 1
		span = width
	}
	maxCount := 1
	for _, c := range buckets {
		maxCount = max(maxCount, c)
	}
	blocks := []rune("▁▂▃▄▅▆▇█")
	var sb strings.Builder
	for i := 0; i < span; i++ {
		c := buckets[minBucket+int64(i)]
		idx := 0
		if c > 0 {
			idx = 1 + (c-1)*7/maxCount
		}
		sb.WriteRune(blocks[idx])
	}
	return lipgloss.NewStyle().Foreground(red).Render(sb.String())
}

func barRow(label string, value, maxValue, width int, color lipgloss.Color) string {
	barWidth := max(3, width/3)
	filled := 0
	if maxValue > 0 {
		filled = value * barWidth / maxValue
	}
	bar := lipgloss.NewStyle().Foreground(color).Render(strings.Repeat("█", filled)) +
		lipgloss.NewStyle().Foreground(dark).Render(strings.Repeat("░", max(0, barWidth-filled)))
	left := lipgloss.NewStyle().Foreground(textColor).Render(label)
	right := lipgloss.NewStyle().Foreground(dim).Render(fmt.Sprint(value))
	line := left + " " + bar + " " + right
	return truncate(line, width)
}

func (m Model) tickerView(width int) string {
	sep := lipgloss.NewStyle().Foreground(dark).Render(" │ ")
	running, waiting := 0, 0
	for _, agent := range m.snapshot.Agents {
		if agent.Status == "running" {
			running++
		}
		if agent.Status == "waiting" {
			waiting++
		}
	}
	state := m.snapshot.ScanState
	if state == "" {
		state = "preparing"
	}
	statusGlyph := "●"
	statusStyle := lipgloss.NewStyle().Foreground(dim)
	switch {
	case running > 0:
		statusGlyph = string([]rune{'◐', '◓', '◑', '◒'}[m.sweepFrame%4])
		statusStyle = lipgloss.NewStyle().Foreground(red).Bold(true)
	case strings.EqualFold(state, "completed"):
		statusStyle = lipgloss.NewStyle().Foreground(green)
	}
	target := ""
	if len(m.snapshot.Targets) > 0 {
		target = m.snapshot.Targets[0]
	}
	if m.snapshot.TargetCount > 1 {
		target += fmt.Sprintf(" (+%d)", m.snapshot.TargetCount-1)
	}
	model := m.snapshot.Model
	if idx := strings.LastIndex(model, "/"); idx >= 0 {
		model = model[idx+1:]
	}
	title := lipgloss.NewStyle().Bold(true).Foreground(white).Render("▓ ARCX TERMINAL")
	status := statusStyle.Render(statusGlyph + " " + strings.ToUpper(state))
	clock := lipgloss.NewStyle().Foreground(dim).Render(time.Now().Format("15:04:05"))
	line1 := strings.Join([]string{
		title,
		status,
		truncate(lipgloss.NewStyle().Foreground(textColor).Render(target), max(8, width/3)),
		truncate(lipgloss.NewStyle().Foreground(dim).Render(model), 24),
		clock,
	}, sep)
	line1 = padRight(line1, width)

	critical, high, medium, low := m.severityCounts()
	findings := lipgloss.NewStyle().Foreground(textColor).Render(
		fmt.Sprintf("FINDINGS %d  C:%d H:%d M:%d L:%d", critical+high+medium+low, critical, high, medium, low))
	agents := lipgloss.NewStyle().Foreground(textColor).Render(
		fmt.Sprintf("AGENTS %d (%d running · %d waiting)", len(m.snapshot.Agents), running, waiting))
	tools := lipgloss.NewStyle().Foreground(textColor).Render(
		fmt.Sprintf("TOOLS %d", m.toolCallCount()))
	usage := ""
	if total := numberValue(m.snapshot.Usage["total_tokens"]); total > 0 {
		usage = fmt.Sprintf("%s TOK", formatCount(total))
		if cost := floatValue(m.snapshot.Usage["cost"]); cost > 0 && !m.snapshot.Subscription {
			usage += fmt.Sprintf(" · $%.2f", cost)
		}
	}
	risk := m.riskScore()
	riskText := lipgloss.NewStyle().Foreground(textColor).Render(
		fmt.Sprintf("RISK %d %s", risk, riskGauge(risk, 10)))
	elapsed := lipgloss.NewStyle().Foreground(dim).Render("⏱ " + fmtElapsed(m.elapsed()))
	parts := []string{findings, agents, tools}
	if usage != "" {
		parts = append(parts, lipgloss.NewStyle().Foreground(textColor).Render(usage))
	}
	parts = append(parts, riskText, elapsed)
	line2 := padRight(strings.Join(parts, sep), width)
	return line1 + "\n" + line2
}

func (m Model) toolCallCount() int {
	n := 0
	for _, event := range m.snapshot.Events {
		if event.Type == "tool" {
			n++
		}
	}
	return n
}

// dashPanel renders one bordered widget with a dim title header.
func dashPanel(title, body string, width, height int) string {
	if height <= 1 {
		return truncate(lipgloss.NewStyle().Foreground(dim).Render("▸ "+title), max(1, width))
	}
	header := truncate(lipgloss.NewStyle().Foreground(mid).Bold(true).Render(title), max(1, width-4))
	content := header
	if rows := max(0, height-3); rows > 0 {
		content += "\n" + fixedPanelBody(body, max(1, width-4), rows)
	}
	return lipgloss.NewStyle().Width(width-2).Height(height-2).
		Border(lipgloss.RoundedBorder()).BorderForeground(dark).Padding(0, 1).Render(content)
}

func (m Model) activityPanelBody(width, rows int) string {
	lines := []string{m.activitySparkline(width)}
	stats := m.toolStats()
	maxCalls := 1
	for _, st := range stats {
		maxCalls = max(maxCalls, st.calls)
	}
	shown := 0
	for _, st := range stats {
		if len(lines) >= rows {
			break
		}
		label := st.name
		if st.running > 0 {
			label += " ●"
		}
		lines = append(lines, barRow(label, st.calls, maxCalls, width, red))
		shown++
	}
	_ = shown
	return strings.Join(lines, "\n")
}

func (m Model) severityPanelBody(width, rows int) string {
	critical, high, medium, low := m.severityCounts()
	lines := []string{
		lipgloss.NewStyle().Foreground(red).Render(fmt.Sprintf("● CRITICAL %d", critical)),
		lipgloss.NewStyle().Foreground(orange).Render(fmt.Sprintf("● HIGH     %d", high)),
		lipgloss.NewStyle().Foreground(amber).Render(fmt.Sprintf("● MEDIUM   %d", medium)),
		lipgloss.NewStyle().Foreground(blue).Render(fmt.Sprintf("● LOW      %d", low)),
		lipgloss.NewStyle().Foreground(textColor).Render(fmt.Sprintf("RISK %d %s", m.riskScore(), riskGauge(m.riskScore(), max(4, width/3)))),
	}
	for _, vuln := range m.snapshot.Vulnerabilities {
		if len(lines) >= rows {
			break
		}
		title := render.StringValue(vuln["title"])
		if title == "" {
			title = render.StringValue(vuln["name"])
		}
		sev := strings.ToUpper(render.StringValue(vuln["severity"]))
		lines = append(lines, truncate(lipgloss.NewStyle().Foreground(dim).Render("▸ "+sev+" "+title), width))
	}
	return strings.Join(lines, "\n")
}

func (m Model) eventTapeBody(width, rows int) string {
	if rows <= 0 {
		return ""
	}
	events := append([]protocol.Event(nil), m.snapshot.Events...)
	sort.SliceStable(events, func(i, j int) bool {
		if events[i].Timestamp != events[j].Timestamp {
			return events[i].Timestamp > events[j].Timestamp
		}
		return events[i].ID > events[j].ID
	})
	var lines []string
	for _, event := range events {
		if len(lines) >= rows {
			break
		}
		t := parseEventTime(event.Timestamp)
		clock := "?:?:?"
		if !t.IsZero() {
			clock = t.Format("15:04:05")
		}
		agent := truncate(m.agentName(event.AgentID), 12)
		var detail string
		if event.Type == "tool" {
			detail = render.StringValue(event.Data["tool_name"]) + " " + render.StringValue(event.Data["status"])
		} else {
			text := strings.TrimSpace(render.StringValue(event.Data["content"]))
			if idx := strings.Index(text, "\n"); idx >= 0 {
				text = text[:idx]
			}
			detail = text
		}
		line := lipgloss.NewStyle().Foreground(dim).Render(clock) + " " +
			lipgloss.NewStyle().Foreground(mid).Render(agent) + " " +
			lipgloss.NewStyle().Foreground(textColor).Render(detail)
		lines = append(lines, truncate(line, width))
	}
	if len(lines) == 0 {
		return lipgloss.NewStyle().Foreground(dim).Render("waiting for events…")
	}
	return strings.Join(lines, "\n")
}

func (m Model) renderDashboardPane(width, height int, border lipgloss.Color) string {
	gridH := dashGridRows(height)
	consoleH := max(4, height-gridH)

	gap := 1
	totalPanelW := width - 2*gap
	w1 := totalPanelW / 3
	w2 := totalPanelW / 3
	w3 := totalPanelW - w1 - w2
	inner := func(w int) int { return max(1, w-4) }
	rows := max(0, gridH-3)

	grid := lipgloss.JoinHorizontal(lipgloss.Top,
		dashPanel("ACTIVITY · TOP TOOLS", m.activityPanelBody(inner(w1), rows), w1, gridH),
		" ",
		dashPanel("SEVERITY / RISK", m.severityPanelBody(inner(w2), rows), w2, gridH),
		" ",
		dashPanel("EVENT TAPE", m.eventTapeBody(inner(w3), rows), w3, gridH),
	)

	agentName := "agent"
	if len(m.snapshot.Agents) > 0 && m.selectedAgent < len(m.snapshot.Agents) {
		agentName = m.snapshot.Agents[m.selectedAgent].Name
	}
	consoleTitle := fmt.Sprintf("AGENT CONSOLE · %s · ctrl+d chat", agentName)
	consoleRows := max(0, consoleH-3)
	visible := visibleContent(m.viewportContent, m.viewport.YOffset, consoleRows)
	spinnerFrame := 0
	if strings.Contains(visible, render.SpinnerMarker) {
		spinnerFrame = m.sweepFrame / 2
	}
	consoleBody := render.AnimateSpinners(m.highlightSelection(visible, m.viewport.YOffset), spinnerFrame)
	console := lipgloss.NewStyle().Width(width-2).Height(consoleH-2).
		Border(lipgloss.RoundedBorder()).BorderForeground(border).Padding(0, 1).
		Render(truncate(lipgloss.NewStyle().Foreground(mid).Bold(true).Render(consoleTitle), max(1, width-4)) +
			"\n" + fixedPanelBody(consoleBody, max(1, width-4), consoleRows))

	content := grid + "\n" + console
	return lipgloss.NewStyle().Width(width).Height(height).
		Border(lipgloss.RoundedBorder()).BorderForeground(border).Render(content)
}
