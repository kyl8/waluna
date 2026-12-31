package pack

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"unicode"
)

const (
	DefaultScale      = 1.2
	TypeDecoration    = "decoration"
	TypeNameplate     = "nameplate"
	TypeProfileEffect = "profile_effect"
)

// Credit records upstream project attribution written into pack.json.
type Credit struct {
	Name string `json:"name"`
	URL  string `json:"url"`
	Note string `json:"note,omitempty"`
}

// EffectLayer describes one timed animation layer in a multi-layer profile effect.
type EffectLayer struct {
	URL         string `json:"url"`
	FallbackURL string `json:"fallbackUrl,omitempty"`
	ZOrder      int    `json:"zOrder"`
	StartMs     int    `json:"startMs"`
	DurationMs  int    `json:"durationMs"`
	Loop        bool   `json:"loop"`
	LoopDelayMs int    `json:"loopDelayMs"`
	Position    string `json:"position,omitempty"` // "intro" | "loop"
	SHA256      string `json:"sha256,omitempty"`
}

// Pack matches Waluna's unified pack.json schema (decorations + nameplates + profile effects).
type Pack struct {
	ID              string   `json:"id"`
	Name            string   `json:"name"`
	Version         string   `json:"version"`
	BaseURL         string   `json:"baseUrl,omitempty"`
	FallbackBaseURL string   `json:"fallbackBaseUrl,omitempty"`
	Credits         []Credit `json:"credits,omitempty"`
	Items           []Item   `json:"items"`
}

// Item describes one deduplicated, normalized avatar decoration, nameplate, or profile effect entry.
type Item struct {
	ID                       string        `json:"id"`
	Type                     string        `json:"type"`
	Name                     string        `json:"name"`
	Category                 string        `json:"category"`
	Source                   string        `json:"source"`
	Animated                 bool          `json:"animated"`
	URL                      string        `json:"url,omitempty"`
	FallbackURL              string        `json:"fallbackUrl,omitempty"`
	StaticURL                string        `json:"staticUrl,omitempty"`
	FallbackStaticURL        string        `json:"fallbackStaticUrl,omitempty"`
	ReducedMotionURL         string        `json:"reducedMotionUrl,omitempty"`
	FallbackReducedMotionURL string        `json:"fallbackReducedMotionUrl,omitempty"`
	Scale                    float64       `json:"scale,omitempty"`
	PaletteColor             string        `json:"paletteColor,omitempty"`
	Layers                   []EffectLayer `json:"layers,omitempty"`
	SHA256                   string        `json:"sha256"`
}

// SortDeterministic orders pack items reproducibly across runs.
func (p *Pack) SortDeterministic() {
	sort.Slice(p.Items, func(i, j int) bool {
		if p.Items[i].Type != p.Items[j].Type {
			return p.Items[i].Type < p.Items[j].Type
		}
		if p.Items[i].Category != p.Items[j].Category {
			return p.Items[i].Category < p.Items[j].Category
		}
		li := strings.ToLower(p.Items[i].Name)
		lj := strings.ToLower(p.Items[j].Name)
		if li != lj {
			return li < lj
		}
		return p.Items[i].ID < p.Items[j].ID
	})
}

// WriteJSON writes pack.json atomically with deterministic indentation.
func WriteJSON(outputDir string, p *Pack) (string, error) {
	p.SortDeterministic()
	if err := os.MkdirAll(outputDir, 0o755); err != nil {
		return "", err
	}
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(p); err != nil {
		return "", err
	}
	data := buf.Bytes()
	target := filepath.Join(outputDir, "pack.json")
	tmp := target + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return "", err
	}
	if err := os.Rename(tmp, target); err != nil {
		_ = os.Remove(tmp)
		return "", err
	}
	return target, nil
}

// Slugify produces a clean lowercase ASCII slug for filenames and IDs.
func Slugify(input string) string {
	var b strings.Builder
	prevDash := false
	for _, r := range strings.ToLower(strings.TrimSpace(input)) {
		switch {
		case (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9'):
			b.WriteRune(r)
			prevDash = false
		case unicode.IsSpace(r) || r == '-' || r == '_' || r == '.' || r == '/':
			if !prevDash && b.Len() > 0 {
				b.WriteByte('-')
				prevDash = true
			}
		}
		if b.Len() >= 48 {
			break
		}
	}
	out := strings.Trim(b.String(), "-")
	if out == "" {
		return "decoration"
	}
	return out
}

// CleanDisplayName converts filenames or slugs into readable titles.
func CleanDisplayName(raw string) string {
	name := strings.TrimSpace(raw)
	ext := filepath.Ext(name)
	if ext != "" && len(ext) <= 5 {
		name = strings.TrimSuffix(name, ext)
	}
	// Strip numeric ordering prefix like "10_Astronaut-Helmet" -> "Astronaut Helmet"
	if idx := strings.IndexByte(name, '_'); idx > 0 && idx <= 4 {
		prefix := name[:idx]
		allDigits := true
		for _, r := range prefix {
			if r < '0' || r > '9' {
				allDigits = false
				break
			}
		}
		if allDigits && idx+1 < len(name) {
			name = name[idx+1:]
		}
	}
	name = strings.ReplaceAll(name, "_", " ")
	name = strings.ReplaceAll(name, "-", " ")
	fields := strings.Fields(name)
	if len(fields) == 0 {
		return "Decoration"
	}
	return strings.Join(fields, " ")
}
