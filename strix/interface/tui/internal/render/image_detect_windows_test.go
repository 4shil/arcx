//go:build windows

package render

import (
	"os"
	"testing"
)

// On Windows the probe must not run at all: waitReadable cannot read the
// reply there, so sending the DA1 query would leave the terminal's answer
// unread in the input stream, surfacing in the prompt as "[?61;4;6;...c".
func TestQueryKittyGraphicsSkippedOnWindows(t *testing.T) {
	reader, writer, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Close()
	defer writer.Close()

	supported, interrupted := queryKittyGraphics(reader, writer)
	if supported || interrupted {
		t.Fatalf("windows probe = (%v, %v), want (false, false)", supported, interrupted)
	}
}
