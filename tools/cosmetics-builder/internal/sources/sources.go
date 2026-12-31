package sources

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

var atomUpdatedRe = regexp.MustCompile(`<updated>([^<]+)</updated>`)

// Config represents sources.json.
type Config struct {
	PackID   string         `json:"packId"`
	PackName string         `json:"packName"`
	Version  string         `json:"version"`
	Sources  []SourceConfig `json:"sources"`
}

// SourceConfig describes a single configured source adapter.
type SourceConfig struct {
	ID       string `json:"id"`
	Type     string `json:"type"`
	Enabled  bool   `json:"enabled"`
	Priority int    `json:"priority"`
	URL      string `json:"url,omitempty"`
	CDNURL   string `json:"cdnUrl,omitempty"`
	Repo     string `json:"repo,omitempty"`
	Subpath  string `json:"subpath,omitempty"`
	Path     string `json:"path,omitempty"`
	Category string `json:"category,omitempty"`
	Notes    string `json:"notes,omitempty"`
}

// DiscoveredEffectLayer describes a raw animation layer discovered from a profile effect catalog.
type DiscoveredEffectLayer struct {
	URL         string
	ZOrder      int
	StartMs     int
	DurationMs  int
	Loop        bool
	LoopDelayMs int
	Position    string
}

// DiscoveredItem represents a single decoration, nameplate, or profile effect candidate returned by an adapter.
type DiscoveredItem struct {
	Type             string // "decoration", "nameplate", or "profile_effect"
	EffectID         string
	Name             string
	Category         string
	Source           string
	SourcePriority   int
	RemoteURL        string
	StaticURL        string
	ReducedMotionURL string
	PaletteColor     string
	Layers           []DiscoveredEffectLayer
	LocalPath        string
	LikelyAnimated   bool
}

// CheckReport summarizes health and freshness for --check-only.
type CheckReport struct {
	ID                 string
	Status             string // "ok", "skipped", "dmca-removed", "local-missing", "failed"
	UpdatedAt          string
	ItemCount          int
	DecorationCount    int
	NameplateCount     int
	ProfileEffectCount int
	AnimatedCount      int
	Note               string
}

// DefaultPriority returns canonical deduplication priority (lower wins):
// custom > decor > 3limssmile > itspi3141 > juleszytb > wickstudio > hayanaga > dev-rick > profilecord.
func DefaultPriority(kind string) int {
	switch strings.ToLower(strings.TrimSpace(kind)) {
	case "custom":
		return 1
	case "decor":
		return 2
	case "3limssmile", "discord-capture":
		return 3
	case "itspi3141":
		return 4
	case "juleszytb":
		return 5
	case "wickstudio":
		return 6
	case "hayanaga":
		return 7
	case "dev-rick", "devrick":
		return 8
	case "profilecord":
		return 9
	default:
		return 10
	}
}

func LoadConfig(path string) (*Config, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var cfg Config
	if err := json.Unmarshal(data, &cfg); err != nil {
		return nil, fmt.Errorf("parse %s: %w", path, err)
	}
	if cfg.PackID == "" {
		cfg.PackID = "waluna-cosmetics"
	}
	if cfg.PackName == "" {
		cfg.PackName = "Waluna Cosmetics"
	}
	if cfg.Version == "" {
		cfg.Version = "1.0.0"
	}
	baseDir := filepath.Dir(path)
	for i := range cfg.Sources {
		if cfg.Sources[i].Priority <= 0 {
			cfg.Sources[i].Priority = DefaultPriority(cfg.Sources[i].Type)
		}
		if cfg.Sources[i].Path != "" && !filepath.IsAbs(cfg.Sources[i].Path) {
			cfg.Sources[i].Path = filepath.Join(baseDir, cfg.Sources[i].Path)
		}
	}
	return &cfg, nil
}

// ParseAdHocSource parses --source specs like:
//   - "custom:./my-frames"
//   - "decor"
//   - "juleszytb:./discord_collectibles/Avatar_Decorations"
//   - "dev-rick:./downloaded-shop"
//   - "profilecord:./exported"
//   - "https://example.com/effects.json"
func ParseAdHocSource(spec string) SourceConfig {
	trimmed := strings.TrimSpace(spec)
	if strings.HasPrefix(trimmed, "http://") || strings.HasPrefix(trimmed, "https://") {
		return SourceConfig{
			ID:       "remote-json",
			Type:     "remote-json",
			Enabled:  true,
			Priority: 5,
			URL:      trimmed,
			Category: "general",
		}
	}
	kind := trimmed
	arg := ""
	if idx := strings.IndexByte(trimmed, ':'); idx > 0 {
		// Handle Windows drive paths like C:\foo by checking prefix length > 1
		if idx > 1 {
			kind = strings.ToLower(strings.TrimSpace(trimmed[:idx]))
			arg = strings.TrimSpace(trimmed[idx+1:])
		} else {
			kind = "custom"
			arg = trimmed
		}
	} else {
		kind = strings.ToLower(trimmed)
	}

	sc := SourceConfig{
		ID:       kind,
		Type:     kind,
		Enabled:  true,
		Priority: DefaultPriority(kind),
		Category: kind,
	}
	switch kind {
	case "decor":
		sc.URL = "https://decor.fieryflames.dev/api/decorations/presets"
		sc.CDNURL = "https://ugc.decor.fieryflames.dev"
		sc.Repo = "decor-discord/vendetta-plugin"
		sc.Category = "community"
		if strings.HasPrefix(arg, "http") {
			sc.URL = arg
		}
	case "3limssmile":
		sc.Repo = DefaultThreeLimsRepo
		sc.URL = DefaultThreeLimsCatalogURL
		sc.Category = "effects"
		if arg != "" {
			if strings.HasPrefix(arg, "http") {
				sc.URL = arg
			} else {
				sc.Path = arg
			}
		}
	case "discord-capture":
		sc.Category = "effects"
		if arg != "" {
			if strings.HasPrefix(arg, "http") {
				sc.URL = arg
			} else {
				sc.Path = arg
			}
		}
	case "itspi3141":
		sc.Repo = "ItsPi3141/discord-fake-avatar-decorations"
		sc.Category = "presets"
		if arg != "" {
			if strings.HasPrefix(arg, "http") {
				sc.URL = arg
			} else {
				sc.Path = arg
			}
		}
	case "juleszytb":
		sc.Repo = "JulesZYTB/discord-collectibles-downloader"
		sc.Subpath = "discord_collectibles/Avatar_Decorations"
		sc.Category = "collectibles"
		if arg != "" {
			sc.Path = arg
		}
	case "wickstudio":
		sc.Repo = "wickstudio/Discord-Avatar-Decoration-Bot"
		sc.URL = "https://raw.githubusercontent.com/wickstudio/Discord-Avatar-Decoration-Bot/main/effects.json"
		sc.Category = "decorations"
		if strings.HasPrefix(arg, "http") {
			sc.URL = arg
		} else if arg != "" {
			sc.Path = arg
		}
	case "hayanaga":
		sc.Repo = "Hayanaga/SillyTavern-AvatarDecorations-CSS"
		sc.Subpath = "dc-decorations"
		sc.Category = "anime"
		if arg != "" {
			sc.Path = arg
		}
	case "dev-rick", "devrick":
		sc.ID = "dev-rick"
		sc.Type = "dev-rick"
		sc.Repo = "Dev-Rick-C137/Discord-Shop-Assets"
		sc.Category = "shop"
		if arg != "" {
			sc.Path = arg
		}
	case "profilecord":
		sc.URL = "https://profilecord.com/discord-avatar-decoration-maker/"
		sc.Category = "presets"
		if arg != "" {
			if strings.HasPrefix(arg, "http") {
				sc.URL = arg
			} else {
				sc.Path = arg
			}
		}
	default:
		// Treat unknown kind:path or bare directory as custom local folder.
		sc.Type = "custom"
		if arg != "" {
			sc.Path = arg
		} else {
			sc.Path = trimmed
		}
	}
	return sc
}

type Client struct {
	HTTP             *http.Client
	OnSnapshot       func(sourceID string, raw []byte)
	FallbackSnapshot func(sourceID string) ([]byte, string, bool)
}

func NewClient() *Client {
	return &Client{
		HTTP: &http.Client{
			Timeout: 20 * time.Second,
		},
	}
}

func (c *Client) FetchBytes(ctx context.Context, rawURL string, maxBytes int64) ([]byte, int, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("User-Agent", "waluna-cosmetics-builder/1.0")
	if strings.Contains(rawURL, "api.github.com") {
		req.Header.Set("Accept", "application/vnd.github+json")
		if token := strings.TrimSpace(os.Getenv("GITHUB_TOKEN")); token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
	}
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()

	limited := io.LimitReader(resp.Body, maxBytes+1)
	data, err := io.ReadAll(limited)
	if err != nil {
		return nil, resp.StatusCode, err
	}
	if int64(len(data)) > maxBytes {
		return nil, resp.StatusCode, fmt.Errorf("response exceeds %d bytes", maxBytes)
	}
	return data, resp.StatusCode, nil
}

type GitHubRepoMeta struct {
	DefaultBranch string `json:"default_branch"`
	PushedAt      string `json:"pushed_at"`
}

type GitHubTreeResponse struct {
	Tree []struct {
		Path string `json:"path"`
		Type string `json:"type"`
	} `json:"tree"`
	Truncated bool `json:"truncated"`
}

func (c *Client) FetchGitHubRepoMeta(ctx context.Context, repo string) (*GitHubRepoMeta, error) {
	if strings.TrimSpace(repo) == "" {
		return nil, nil
	}
	data, status, err := c.FetchBytes(ctx, "https://api.github.com/repos/"+repo, 512*1024)
	if err == nil && status == http.StatusOK {
		var meta GitHubRepoMeta
		if jerr := json.Unmarshal(data, &meta); jerr == nil && meta.DefaultBranch != "" {
			return &meta, nil
		}
	}
	// Rate-limit resilient fallback via GitHub public commits.atom feed (no API quota).
	atomData, atomStatus, atomErr := c.FetchBytes(ctx, fmt.Sprintf("https://github.com/%s/commits.atom", repo), 512*1024)
	if atomErr == nil && atomStatus == http.StatusOK {
		pushed := ""
		if m := atomUpdatedRe.FindSubmatch(atomData); len(m) == 2 {
			pushed = string(m[1])
		}
		branch := "main"
		if strings.Contains(strings.ToLower(string(atomData)), "dmca-compliance") {
			branch = "dmca-compliance"
		}
		return &GitHubRepoMeta{
			DefaultBranch: branch,
			PushedAt:      pushed,
		}, nil
	}
	if err != nil {
		return nil, err
	}
	return nil, fmt.Errorf("github api HTTP %d", status)
}

func (c *Client) FetchGitHubTree(ctx context.Context, repo, branch string) (*GitHubTreeResponse, error) {
	if branch == "" {
		branch = "main"
	}
	u := fmt.Sprintf("https://api.github.com/repos/%s/git/trees/%s?recursive=1", repo, branch)
	data, status, err := c.FetchBytes(ctx, u, 16*1024*1024)
	if err == nil && status == http.StatusOK {
		var tree GitHubTreeResponse
		if jerr := json.Unmarshal(data, &tree); jerr == nil {
			return &tree, nil
		}
	}
	// Rate-limit resilient fallback via jsDelivr flat file index API (no GitHub API quota).
	jsdURL := fmt.Sprintf("https://data.jsdelivr.com/v1/packages/gh/%s@%s/flat", repo, branch)
	jsdData, jsdStatus, jsdErr := c.FetchBytes(ctx, jsdURL, 16*1024*1024)
	if jsdErr == nil && jsdStatus == http.StatusOK {
		var flat struct {
			Files []struct {
				Name string `json:"name"`
			} `json:"files"`
		}
		if jerr := json.Unmarshal(jsdData, &flat); jerr == nil && len(flat.Files) > 0 {
			tree := &GitHubTreeResponse{}
			for _, f := range flat.Files {
				tree.Tree = append(tree.Tree, struct {
					Path string `json:"path"`
					Type string `json:"type"`
				}{
					Path: strings.TrimPrefix(f.Name, "/"),
					Type: "blob",
				})
			}
			return tree, nil
		}
	}
	// Rate-limit & large-repo resilient fallback via treeless/blobless git clone (downloads zero file blobs).
	if gitTree, gitErr := fetchGitHubTreeViaGit(ctx, repo, branch); gitErr == nil && len(gitTree.Tree) > 0 {
		return gitTree, nil
	}
	if err != nil {
		return nil, err
	}
	if status == http.StatusForbidden {
		return nil, fmt.Errorf("github api rate-limited (HTTP 403; set GITHUB_TOKEN)")
	}
	return nil, fmt.Errorf("github tree HTTP %d", status)
}

func fetchGitHubTreeViaGit(ctx context.Context, repo, branch string) (*GitHubTreeResponse, error) {
	if _, err := exec.LookPath("git"); err != nil {
		return nil, err
	}
	tmpDir, err := os.MkdirTemp("", "waluna-git-tree-*")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(tmpDir)

	cloneCtx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	cloneURL := fmt.Sprintf("https://github.com/%s.git", repo)
	cmd := exec.CommandContext(cloneCtx, "git", "clone", "--bare", "--depth=1", "--filter=blob:none", "--single-branch", "--branch", branch, cloneURL, tmpDir)
	if out, err := cmd.CombinedOutput(); err != nil {
		return nil, fmt.Errorf("git clone %s: %v (%s)", repo, err, strings.TrimSpace(string(out)))
	}

	lsCmd := exec.CommandContext(cloneCtx, "git", "--git-dir", tmpDir, "-c", "core.quotepath=false", "ls-tree", "-r", "--name-only", "HEAD")
	var stdout bytes.Buffer
	lsCmd.Stdout = &stdout
	if err := lsCmd.Run(); err != nil {
		return nil, err
	}

	tree := &GitHubTreeResponse{}
	for _, line := range strings.Split(stdout.String(), "\n") {
		p := strings.TrimSpace(line)
		if p == "" {
			continue
		}
		tree.Tree = append(tree.Tree, struct {
			Path string `json:"path"`
			Type string `json:"type"`
		}{
			Path: p,
			Type: "blob",
		})
	}
	return tree, nil
}

func FormatShortDate(iso string) string {
	if len(iso) >= 10 {
		return iso[:10]
	}
	if iso == "" {
		return "-"
	}
	return iso
}
