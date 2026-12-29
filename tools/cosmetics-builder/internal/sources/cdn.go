package sources

import (
	"fmt"
	"net/url"
	"regexp"
	"strings"
)

var discordPresetPattern = regexp.MustCompile(`(?i)/avatar-decoration-presets/(a_[0-9a-f]+)\.(png|webp)$`)
var discordHashInStringPattern = regexp.MustCompile(`(?i)(?:^|[/_\-])(a_[0-9a-f]{32})(?:\.|_|$)`)

// Discord CDN rejects non-allowlisted sizes (including 288) with HTTP 400.
// With passthrough=true Discord returns the native unresized APNG regardless,
// so we snap requested sizes to the nearest supported Discord CDN size >= size.
var discordCDNSizes = []int{16, 20, 24, 32, 40, 48, 56, 60, 64, 80, 96, 100, 128, 160, 240, 256, 300, 320, 480, 512, 600, 640, 1024}

func snapDiscordCDNSize(size int) int {
	if size <= 0 {
		size = 288
	}
	for _, allowed := range discordCDNSizes {
		if allowed >= size {
			return allowed
		}
	}
	return discordCDNSizes[len(discordCDNSizes)-1]
}

// NormalizeDiscordPresetURL ensures any Discord CDN animated preset URL matching
// /avatar-decoration-presets/a_<hash>.png (or .webp) requests the animated APNG via
// .png?size=<allowed>&passthrough=true instead of a static frame.
func NormalizeDiscordPresetURL(raw string, size int) string {
	return buildDiscordPresetURL(raw, size, true)
}

// DiscordStaticPresetURL returns the static first-frame URL (passthrough=false)
// for a Discord CDN animated preset URL, or "" if the URL is not a Discord preset.
func DiscordStaticPresetURL(raw string, size int) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return ""
	}
	if !discordPresetPattern.MatchString(u.Path) {
		return ""
	}
	return buildDiscordPresetURL(trimmed, size, false)
}

func buildDiscordPresetURL(raw string, size int, passthrough bool) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	cdnSize := snapDiscordCDNSize(size)
	u, err := url.Parse(trimmed)
	if err != nil {
		return trimmed
	}
	if m := discordPresetPattern.FindStringSubmatch(u.Path); len(m) == 3 {
		// Force .png extension so passthrough=true returns animated APNG cleanly.
		idx := strings.LastIndex(strings.ToLower(u.Path), "/avatar-decoration-presets/")
		if idx >= 0 {
			u.Path = u.Path[:idx] + "/avatar-decoration-presets/" + m[1] + ".png"
		}
		q := u.Query()
		q.Set("size", fmt.Sprintf("%d", cdnSize))
		if passthrough {
			q.Set("passthrough", "true")
		} else {
			q.Set("passthrough", "false")
		}
		u.RawQuery = q.Encode()
		return u.String()
	}
	return trimmed
}

// ExtractDiscordPresetHash extracts a canonical lowercase Discord decoration hash
// (e.g. "a_d34c0f51a48472baf6d63a84a9117f7f") from either a Discord CDN URL or a
// collectibles repo filename such as "A Real Fungi_a_<32hex>.png".
func ExtractDiscordPresetHash(raw string) string {
	if raw == "" {
		return ""
	}
	decoded, err := url.PathUnescape(raw)
	if err != nil {
		decoded = raw
	}
	if m := discordHashInStringPattern.FindStringSubmatch(decoded); len(m) == 2 {
		return strings.ToLower(m[1])
	}
	return ""
}

// IsLikelyAnimatedURL checks naming/CDN hints used during --check-only estimates.
func IsLikelyAnimatedURL(raw string) bool {
	lower := strings.ToLower(raw)
	return strings.Contains(lower, "/avatar-decoration-presets/a_") ||
		strings.Contains(lower, "/animated/") ||
		strings.Contains(lower, `\animated\`) ||
		strings.HasSuffix(lower, ".gif")
}
