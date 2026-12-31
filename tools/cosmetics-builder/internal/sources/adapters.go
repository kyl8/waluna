package sources

import (
	"context"
	"encoding/json"
	"fmt"
	"html"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"waluna/tools/cosmetics-builder/internal/pack"
)

var allowedLocalExts = map[string]bool{
	".png":  true,
	".apng": true,
	".webp": true,
	".gif":  true,
}

var allowedNameplateExts = map[string]bool{
	".png":  true,
	".apng": true,
	".webp": true,
	".gif":  true,
	".webm": true,
}

var profileCordLinkRe = regexp.MustCompile(`(?is)<a[^>]+title="([^"]+)"[^>]*>.*?<img[^>]+src="([^"]*avatar-decoration-presets/[^"]+)"`)
var discordPresetInlineRe = regexp.MustCompile(`https?://cdn\.discordapp\.com/avatar-decoration-presets/[a-zA-Z0-9_]+\.(?:png|webp)(?:\?[^"'\s<>]*)?`)
var hayanagaCSSFileRe = regexp.MustCompile(`dc-decorations/([^"'()\s]+\.(?:png|webp|gif))`)
var githubTreeFolderRe = regexp.MustCompile(`discord_collectibles/Nameplates/([^"/\\]+)(?:"|/)`)
var githubNameplateFileRe = regexp.MustCompile(`discord_collectibles/Nameplates/([^"/\\]+)/(Animated|Static)/([^"/\\]+\.(?:png|webp|gif|webm))`)
var julesDecNameSplitRe = regexp.MustCompile(`(?i)_a_[0-9a-f]{32}\.[^.]+$`)
var julesTrailingIDRe = regexp.MustCompile(`(?i)(?:_animated_image_path|_static_image_path|_video_path|_static)?(?:_\d{15,22})?\.[^.]+$`)
var julesSnowflakeRe = regexp.MustCompile(`_(\d{15,22})\.[^.]+$`)

// Discover runs the matching adapter for a SourceConfig, returning discovered items and a CheckReport.
func (c *Client) Discover(ctx context.Context, sc SourceConfig, maxSize int) ([]DiscoveredItem, CheckReport) {
	switch strings.ToLower(sc.Type) {
	case "custom":
		return c.discoverLocalFolder(sc, false)
	case "decor":
		return c.discoverDecor(ctx, sc)
	case "3limssmile":
		return c.discoverThreeLimsSmile(ctx, sc, maxSize)
	case "discord-capture":
		return c.discoverDiscordCapture(ctx, sc, maxSize)
	case "itspi3141":
		return c.discoverItsPi3141(ctx, sc, maxSize)
	case "juleszytb":
		return c.discoverJulesZYTB(ctx, sc)
	case "wickstudio":
		return c.discoverWickStudio(ctx, sc, maxSize)
	case "hayanaga":
		return c.discoverHayanaga(ctx, sc)
	case "dev-rick", "devrick":
		return c.discoverDevRick(ctx, sc)
	case "profilecord":
		return c.discoverProfileCord(ctx, sc, maxSize)
	case "remote-json":
		return c.discoverRemoteJSON(ctx, sc, maxSize)
	default:
		return c.discoverLocalFolder(sc, false)
	}
}

func (c *Client) discoverLocalFolder(sc SourceConfig, prioritizeAnimatedDir bool) ([]DiscoveredItem, CheckReport) {
	rep := CheckReport{ID: sc.ID, UpdatedAt: "local"}
	if sc.Path == "" {
		rep.Status = "skipped"
		rep.Note = "no local path configured"
		return nil, rep
	}
	info, err := os.Stat(sc.Path)
	if err != nil || !info.IsDir() {
		rep.Status = "local-missing"
		rep.Note = fmt.Sprintf("folder not present (%s)", sc.Path)
		return nil, rep
	}

	var animatedFirst []DiscoveredItem
	var others []DiscoveredItem
	_ = filepath.WalkDir(sc.Path, func(p string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		ext := strings.ToLower(filepath.Ext(d.Name()))
		rel, _ := filepath.Rel(sc.Path, p)
		relSlash := filepath.ToSlash(rel)
		lowerRel := strings.ToLower(relSlash)
		itemType := pack.TypeDecoration
		if strings.Contains(lowerRel, "nameplates/") || strings.HasPrefix(lowerRel, "nameplates/") || strings.Contains(lowerRel, "nameplate/") {
			itemType = pack.TypeNameplate
		} else if strings.Contains(lowerRel, "profile_effects/") || strings.HasPrefix(lowerRel, "profile_effects/") || strings.Contains(lowerRel, "effects/") {
			itemType = pack.TypeProfileEffect
		}
		if itemType == pack.TypeNameplate {
			if !allowedNameplateExts[ext] {
				return nil
			}
		} else if !allowedLocalExts[ext] {
			return nil
		}
		name := deriveNameFromRelPath(relSlash, d.Name())
		category := sc.Category
		if category == "" {
			category = sc.ID
		}
		inAnimatedDir := strings.Contains(lowerRel, "/animated/") ||
			strings.HasPrefix(lowerRel, "animated/")
		item := DiscoveredItem{
			Type:           itemType,
			Name:           name,
			Category:       category,
			Source:         sc.ID,
			SourcePriority: sc.Priority,
			LocalPath:      p,
			LikelyAnimated: inAnimatedDir || ext == ".gif" || ext == ".apng" || ext == ".webm",
		}
		if prioritizeAnimatedDir && inAnimatedDir {
			animatedFirst = append(animatedFirst, item)
		} else {
			others = append(others, item)
		}
		return nil
	})

	items := append(animatedFirst, others...)
	rep.Status = "ok"
	rep.ItemCount = len(items)
	for _, it := range items {
		switch it.Type {
		case pack.TypeNameplate:
			rep.NameplateCount++
		case pack.TypeProfileEffect:
			rep.ProfileEffectCount++
		default:
			rep.DecorationCount++
		}
		if it.LikelyAnimated {
			rep.AnimatedCount++
		}
	}
	rep.Note = fmt.Sprintf("local dir (%s)", sc.Path)
	return items, rep
}

func deriveNameFromRelPath(relSlash, fileName string) string {
	parts := strings.Split(relSlash, "/")
	// For structures like "<ItemName>/Animated/<file>.png", prefer <ItemName>.
	if len(parts) >= 3 {
		parent := strings.ToLower(parts[len(parts)-2])
		if parent == "animated" || parent == "static" {
			return pack.CleanDisplayName(parts[len(parts)-3])
		}
	}
	return pack.CleanDisplayName(fileName)
}

func (c *Client) discoverDecor(ctx context.Context, sc SourceConfig) ([]DiscoveredItem, CheckReport) {
	rep := CheckReport{ID: sc.ID}
	apiURL := sc.URL
	if apiURL == "" {
		apiURL = "https://decor.fieryflames.dev/api/decorations/presets"
	}
	cdnBase := strings.TrimRight(sc.CDNURL, "/")
	if cdnBase == "" {
		cdnBase = "https://ugc.decor.fieryflames.dev"
	}

	data, status, err := c.FetchBytes(ctx, apiURL, 8*1024*1024)
	if err == nil && status != http.StatusOK {
		err = fmt.Errorf("HTTP %d", status)
	}
	if err != nil && c.FallbackSnapshot != nil {
		if snap, _, ok := c.FallbackSnapshot(sc.ID); ok {
			data = snap
			err = nil
		}
	} else if err == nil && c.OnSnapshot != nil {
		c.OnSnapshot(sc.ID, data)
	}
	if err != nil {
		rep.Status = "failed"
		rep.Note = err.Error()
		return nil, rep
	}

	var presets []struct {
		ID          string `json:"id"`
		Name        string `json:"name"`
		UpdatedAt   string `json:"updatedAt"`
		Decorations []struct {
			Hash     string `json:"hash"`
			Animated bool   `json:"animated"`
			Alt      string `json:"alt"`
		} `json:"decorations"`
	}
	if err := json.Unmarshal(data, &presets); err != nil {
		rep.Status = "failed"
		rep.Note = "invalid decor presets json"
		return nil, rep
	}

	latest := ""
	var items []DiscoveredItem
	for _, preset := range presets {
		if preset.UpdatedAt > latest {
			latest = preset.UpdatedAt
		}
		for _, dec := range preset.Decorations {
			hash := strings.TrimSpace(dec.Hash)
			if hash == "" {
				continue
			}
			name := strings.TrimSpace(dec.Alt)
			if name == "" {
				name = preset.Name
			}
			items = append(items, DiscoveredItem{
				Type:           pack.TypeDecoration,
				Name:           CleanCosmeticTitle(name),
				Category:       ClassifyCosmeticCategory(pack.TypeDecoration, name, sc.ID),
				Source:         sc.ID,
				SourcePriority: sc.Priority,
				RemoteURL:      fmt.Sprintf("%s/%s.png", cdnBase, hash),
				LikelyAnimated: dec.Animated,
			})
			if dec.Animated {
				rep.AnimatedCount++
			}
		}
	}

	rep.Status = "ok"
	rep.UpdatedAt = FormatShortDate(latest)
	rep.ItemCount = len(items)
	rep.Note = fmt.Sprintf("%d presets", len(presets))
	return items, rep
}

func (c *Client) discoverItsPi3141(ctx context.Context, sc SourceConfig, maxSize int) ([]DiscoveredItem, CheckReport) {
	if sc.Path != "" {
		if info, err := os.Stat(sc.Path); err == nil && info.IsDir() {
			return c.discoverLocalFolder(sc, true)
		}
	}
	if sc.URL != "" {
		return c.discoverRemoteJSON(ctx, sc, maxSize)
	}
	rep := CheckReport{ID: sc.ID}
	repo := sc.Repo
	if repo == "" {
		repo = "ItsPi3141/discord-fake-avatar-decorations"
	}
	meta, err := c.FetchGitHubRepoMeta(ctx, repo)
	if err != nil {
		rep.Status = "failed"
		rep.Note = err.Error()
		return nil, rep
	}
	rep.UpdatedAt = FormatShortDate(meta.PushedAt)
	if strings.Contains(strings.ToLower(meta.DefaultBranch), "dmca") {
		rep.Status = "dmca-removed"
		rep.Note = "upstream branch is dmca-compliance (pass --source itspi3141:./local-dir if mirrored)"
		return nil, rep
	}

	tree, err := c.FetchGitHubTree(ctx, repo, meta.DefaultBranch)
	if err != nil {
		rep.Status = "failed"
		rep.Note = err.Error()
		return nil, rep
	}
	var items []DiscoveredItem
	for _, entry := range tree.Tree {
		if entry.Type != "blob" {
			continue
		}
		lower := strings.ToLower(entry.Path)
		if !strings.Contains(lower, "decoration") {
			continue
		}
		ext := strings.ToLower(filepath.Ext(entry.Path))
		if !allowedLocalExts[ext] {
			continue
		}
		rawURL := fmt.Sprintf("https://raw.githubusercontent.com/%s/%s/%s", repo, meta.DefaultBranch, escapeGitHubPath(entry.Path))
		items = append(items, DiscoveredItem{
			Name:           pack.CleanDisplayName(filepath.Base(entry.Path)),
			Category:       "presets",
			Source:         sc.ID,
			SourcePriority: sc.Priority,
			RemoteURL:      rawURL,
			LikelyAnimated: true,
		})
	}
	rep.Status = "ok"
	rep.ItemCount = len(items)
	rep.AnimatedCount = len(items)
	rep.Note = "branch " + meta.DefaultBranch
	return items, rep
}

func (c *Client) discoverJulesZYTB(ctx context.Context, sc SourceConfig) ([]DiscoveredItem, CheckReport) {
	if sc.Path != "" {
		if info, err := os.Stat(sc.Path); err == nil && info.IsDir() {
			return c.discoverLocalFolder(sc, true)
		}
	}
	rep := CheckReport{ID: sc.ID}
	repo := sc.Repo
	if repo == "" {
		repo = "JulesZYTB/discord-collectibles-downloader"
	}
	subpath := strings.Trim(sc.Subpath, "/")
	if subpath == "" {
		subpath = "discord_collectibles/Avatar_Decorations"
	}
	meta, err := c.FetchGitHubRepoMeta(ctx, repo)
	if err != nil {
		rep.Status = "failed"
		rep.Note = err.Error()
		return nil, rep
	}
	rep.UpdatedAt = FormatShortDate(meta.PushedAt)

	tree, err := c.FetchGitHubTree(ctx, repo, meta.DefaultBranch)
	if err != nil {
		// Graceful rate-limit fallback: scrape public Nameplates directory HTML on github.com
		if npItems := c.discoverJulesNameplatesHTMLFallback(ctx, repo, meta.DefaultBranch, sc); len(npItems) > 0 {
			rep.Status = "ok"
			rep.ItemCount = len(npItems)
			rep.NameplateCount = len(npItems)
			rep.AnimatedCount = len(npItems)
			rep.Note = "Nameplates HTML fallback (set GITHUB_TOKEN for full tree)"
			return npItems, rep
		}
		rep.Status = "failed"
		rep.Note = err.Error()
		return nil, rep
	}

	type groupFiles struct {
		itemType string
		animated []string
		video    []string
		static   []string
	}
	byItem := make(map[string]*groupFiles)
	var order []string

	decPrefix := subpath + "/"
	npPrefix := "discord_collectibles/Nameplates/"

	for _, entry := range tree.Tree {
		if entry.Type != "blob" {
			continue
		}
		var itemType, rel string
		if strings.HasPrefix(entry.Path, decPrefix) {
			itemType = pack.TypeDecoration
			rel = strings.TrimPrefix(entry.Path, decPrefix)
		} else if strings.HasPrefix(entry.Path, npPrefix) {
			itemType = pack.TypeNameplate
			rel = strings.TrimPrefix(entry.Path, npPrefix)
		} else {
			continue
		}

		ext := strings.ToLower(filepath.Ext(entry.Path))
		if itemType == pack.TypeNameplate {
			if !allowedNameplateExts[ext] {
				continue
			}
		} else if !allowedLocalExts[ext] {
			continue
		}

		parts := strings.Split(rel, "/")
		itemKey := itemType + "::" + parts[0]
		if _, ok := byItem[itemKey]; !ok {
			byItem[itemKey] = &groupFiles{itemType: itemType}
			order = append(order, itemKey)
		}
		lowerRel := strings.ToLower(rel)
		if strings.Contains(lowerRel, "/animated/") || strings.HasPrefix(lowerRel, "animated/") {
			if ext == ".webm" {
				byItem[itemKey].video = append(byItem[itemKey].video, entry.Path)
			} else {
				byItem[itemKey].animated = append(byItem[itemKey].animated, entry.Path)
			}
		} else if strings.Contains(lowerRel, "/video/") || strings.HasPrefix(lowerRel, "video/") || ext == ".webm" {
			byItem[itemKey].video = append(byItem[itemKey].video, entry.Path)
		} else {
			byItem[itemKey].static = append(byItem[itemKey].static, entry.Path)
		}
	}

	rawGitHubURL := func(p string) string {
		if p == "" {
			return ""
		}
		return fmt.Sprintf("https://raw.githubusercontent.com/%s/%s/%s", repo, meta.DefaultBranch, escapeGitHubPath(p))
	}

	var items []DiscoveredItem
	for _, key := range order {
		grp := byItem[key]
		folderName := strings.SplitN(key, "::", 2)[1]
		if strings.Contains(strings.ToLower(folderName), "[test]") {
			continue
		}

		if grp.itemType == pack.TypeDecoration {
			chosen := grp.animated
			isAnim := true
			if len(chosen) == 0 {
				chosen = grp.static
				isAnim = false
			}
			// Index static files by cleaned stem so multi-item bundle folders match cleanly.
			staticByStem := make(map[string]string, len(grp.static))
			var defaultStatic string
			for _, sp := range grp.static {
				if defaultStatic == "" {
					defaultStatic = sp
				}
				stem := strings.ToLower(cleanJulesFileName(filepath.Base(sp)))
				if stem != "" && staticByStem[stem] == "" {
					staticByStem[stem] = sp
				}
			}

			// Group duplicate bundle aliases by Discord preset hash and keep the cleanest title
			// (avoiding long accessibility alt-text sentences like "A glossy chrome heart that blooms...").
			uniqueChosen := pickBestJulesFilesByKey(chosen, func(p string) string {
				return ExtractDiscordPresetHash(p)
			})
			multi := len(uniqueChosen) > 1
			for _, p := range uniqueChosen {
				displayName := pack.CleanDisplayName(folderName)
				if multi {
					if fn := cleanJulesFileName(filepath.Base(p)); fn != "" {
						displayName = pack.CleanDisplayName(fn)
					}
				}
				if strings.Contains(strings.ToLower(displayName), "[test]") || isLongAltTextSentence(displayName) {
					if !isLongAltTextSentence(pack.CleanDisplayName(folderName)) {
						displayName = pack.CleanDisplayName(folderName)
					}
				}
				displayName = CleanCosmeticTitle(displayName)
				staticPath := staticByStem[strings.ToLower(cleanJulesFileName(filepath.Base(p)))]
				if staticPath == "" && !multi {
					staticPath = defaultStatic
				}
				rep.DecorationCount++
				items = append(items, DiscoveredItem{
					Type:           pack.TypeDecoration,
					Name:           displayName,
					Category:       ClassifyCosmeticCategory(pack.TypeDecoration, displayName, sc.ID),
					Source:         sc.ID,
					SourcePriority: sc.Priority,
					RemoteURL:      rawGitHubURL(p),
					StaticURL:      rawGitHubURL(staticPath),
					LikelyAnimated: isAnim,
				})
				if isAnim {
					rep.AnimatedCount++
				}
			}
			continue
		}

		// Nameplates: prefer Animated APNG/WebP, then Video WebM (+ Static PNG fallback), then Static PNG.
		staticBySnowflake := make(map[string]string, len(grp.static))
		staticByStem := make(map[string]string, len(grp.static))
		var defaultStatic string
		for _, sp := range grp.static {
			lowerSP := strings.ToLower(sp)
			if defaultStatic == "" || strings.Contains(lowerSP, "static_image_path") {
				defaultStatic = sp
			}
			if m := julesSnowflakeRe.FindStringSubmatch(filepath.Base(sp)); len(m) == 2 && staticBySnowflake[m[1]] == "" {
				staticBySnowflake[m[1]] = sp
			}
			if stem := strings.ToLower(cleanJulesFileName(filepath.Base(sp))); stem != "" && staticByStem[stem] == "" {
				staticByStem[stem] = sp
			}
		}

		chosen := grp.animated
		isAnim := true
		if len(chosen) == 0 && len(grp.video) > 0 {
			chosen = grp.video
			isAnim = true
		} else if len(chosen) == 0 {
			chosen = grp.static
			isAnim = false
		}

		// Deduplicate bundle aliases that share the exact same Discord snowflake ID, keeping the cleanest title.
		uniqueChosen := pickBestJulesFilesByKey(chosen, func(p string) string {
			if m := julesSnowflakeRe.FindStringSubmatch(filepath.Base(p)); len(m) == 2 {
				return m[1]
			}
			return ""
		})

		multi := len(uniqueChosen) > 1
		for _, p := range uniqueChosen {
			displayName := pack.CleanDisplayName(folderName)
			if multi {
				if fn := cleanJulesFileName(filepath.Base(p)); fn != "" {
					displayName = pack.CleanDisplayName(fn)
				}
			}
			if isLongAltTextSentence(displayName) && !isLongAltTextSentence(pack.CleanDisplayName(folderName)) {
				displayName = pack.CleanDisplayName(folderName)
			}
			displayName = CleanCosmeticTitle(displayName)
			var staticPath string
			if m := julesSnowflakeRe.FindStringSubmatch(filepath.Base(p)); len(m) == 2 {
				staticPath = staticBySnowflake[m[1]]
			}
			if staticPath == "" {
				staticPath = staticByStem[strings.ToLower(cleanJulesFileName(filepath.Base(p)))]
			}
			if staticPath == "" && !multi {
				staticPath = defaultStatic
			}
			rep.NameplateCount++
			items = append(items, DiscoveredItem{
				Type:           pack.TypeNameplate,
				Name:           displayName,
				Category:       ClassifyCosmeticCategory(pack.TypeNameplate, displayName, sc.ID),
				Source:         sc.ID,
				SourcePriority: sc.Priority,
				RemoteURL:      rawGitHubURL(p),
				StaticURL:      rawGitHubURL(staticPath),
				LikelyAnimated: isAnim,
			})
			if isAnim {
				rep.AnimatedCount++
			}
		}
	}

	rep.Status = "ok"
	rep.ItemCount = len(items)
	rep.Note = "Discord Shop Decorations + Nameplates"
	return items, rep
}

func cleanJulesFileName(base string) string {
	s := julesDecNameSplitRe.ReplaceAllString(base, "")
	s = julesTrailingIDRe.ReplaceAllString(s, "")
	return strings.TrimSpace(s)
}

func isLongAltTextSentence(name string) bool {
	trimmed := strings.TrimSpace(name)
	if len(trimmed) >= 42 {
		return true
	}
	words := strings.Fields(trimmed)
	if len(words) >= 6 {
		first := strings.ToLower(words[0])
		if first == "a" || first == "an" || first == "the" || first == "two" || first == "three" || first == "four" {
			return true
		}
	}
	return false
}

func julesTitleScore(filePath string) int {
	name := cleanJulesFileName(filepath.Base(filePath))
	score := len(name)
	if isLongAltTextSentence(name) {
		score += 500
	}
	if strings.Contains(strings.ToLower(name), "bundle") {
		score += 10
	}
	return score
}

func pickBestJulesFilesByKey(files []string, keyFn func(string) string) []string {
	var order []string
	best := make(map[string]string, len(files))
	var unkeyed []string
	for _, p := range files {
		k := keyFn(p)
		if k == "" {
			unkeyed = append(unkeyed, p)
			continue
		}
		cur, exists := best[k]
		if !exists {
			best[k] = p
			order = append(order, k)
		} else if julesTitleScore(p) < julesTitleScore(cur) {
			best[k] = p
		}
	}
	out := make([]string, 0, len(order)+len(unkeyed))
	for _, k := range order {
		out = append(out, best[k])
	}
	out = append(out, unkeyed...)
	return out
}

func (c *Client) discoverJulesNameplatesHTMLFallback(ctx context.Context, repo, branch string, sc SourceConfig) []DiscoveredItem {
	dirURL := fmt.Sprintf("https://github.com/%s/tree/%s/discord_collectibles/Nameplates", repo, branch)
	data, status, err := c.FetchBytes(ctx, dirURL, 2*1024*1024)
	if err != nil || status != http.StatusOK {
		return nil
	}
	seenFolders := make(map[string]bool)
	var folders []string
	for _, m := range githubTreeFolderRe.FindAllStringSubmatch(string(data), -1) {
		folder := html.UnescapeString(strings.TrimSpace(m[1]))
		if folder == "" || seenFolders[folder] || strings.Contains(folder, ".") {
			continue
		}
		seenFolders[folder] = true
		folders = append(folders, folder)
		if len(folders) >= 24 {
			break
		}
	}
	var items []DiscoveredItem
	for _, folder := range folders {
		subURL := fmt.Sprintf("https://github.com/%s/tree/%s/discord_collectibles/Nameplates/%s/Animated", repo, branch, url.PathEscape(folder))
		subData, subStatus, subErr := c.FetchBytes(ctx, subURL, 1024*1024)
		if subErr != nil || subStatus != http.StatusOK {
			continue
		}
		var bestFile string
		for _, fm := range githubNameplateFileRe.FindAllStringSubmatch(string(subData), -1) {
			fileName := html.UnescapeString(strings.TrimSpace(fm[3]))
			lower := strings.ToLower(fileName)
			if strings.HasSuffix(lower, ".png") || strings.HasSuffix(lower, ".webp") {
				bestFile = fileName
				break
			}
			if bestFile == "" && strings.HasSuffix(lower, ".webm") {
				bestFile = fileName
			}
		}
		if bestFile == "" {
			continue
		}
		relPath := fmt.Sprintf("discord_collectibles/Nameplates/%s/Animated/%s", folder, bestFile)
		rawURL := fmt.Sprintf("https://raw.githubusercontent.com/%s/%s/%s", repo, branch, escapeGitHubPath(relPath))
		cleanFolder := CleanCosmeticTitle(folder)
		items = append(items, DiscoveredItem{
			Type:           pack.TypeNameplate,
			Name:           cleanFolder,
			Category:       ClassifyCosmeticCategory(pack.TypeNameplate, cleanFolder, sc.ID),
			Source:         sc.ID,
			SourcePriority: sc.Priority,
			RemoteURL:      rawURL,
			LikelyAnimated: true,
		})
	}
	return items
}

func (c *Client) discoverWickStudio(ctx context.Context, sc SourceConfig, maxSize int) ([]DiscoveredItem, CheckReport) {
	rep := CheckReport{ID: sc.ID}
	if sc.Repo != "" {
		if meta, err := c.FetchGitHubRepoMeta(ctx, sc.Repo); err == nil && meta != nil {
			rep.UpdatedAt = FormatShortDate(meta.PushedAt)
		}
	}
	manifestURL := sc.URL
	if manifestURL == "" {
		manifestURL = "https://raw.githubusercontent.com/wickstudio/Discord-Avatar-Decoration-Bot/main/effects.json"
	}

	var data []byte
	var err error
	if sc.Path != "" {
		data, err = os.ReadFile(sc.Path)
	} else {
		var status int
		data, status, err = c.FetchBytes(ctx, manifestURL, 4*1024*1024)
		if err == nil && status != http.StatusOK {
			err = fmt.Errorf("HTTP %d", status)
		}
		if err != nil && c.FallbackSnapshot != nil {
			if snap, _, ok := c.FallbackSnapshot(sc.ID); ok {
				data = snap
				err = nil
			}
		} else if err == nil && c.OnSnapshot != nil {
			c.OnSnapshot(sc.ID, data)
		}
	}
	if err != nil {
		rep.Status = "failed"
		rep.Note = err.Error()
		return nil, rep
	}

	var entries []struct {
		ID       string `json:"id"`
		URL      string `json:"url"`
		Label    string `json:"label"`
		Name     string `json:"name"`
		Category string `json:"category"`
	}
	if err := json.Unmarshal(data, &entries); err != nil {
		rep.Status = "failed"
		rep.Note = "invalid effects.json"
		return nil, rep
	}

	var items []DiscoveredItem
	for _, e := range entries {
		if strings.TrimSpace(e.URL) == "" {
			continue
		}
		normalized := NormalizeDiscordPresetURL(e.URL, maxSize)
		name := strings.TrimSpace(e.Label)
		if name == "" {
			name = strings.TrimSpace(e.Name)
		}
		if name == "" {
			name = e.ID
		}
		anim := IsLikelyAnimatedURL(normalized)
		cleanName := CleanCosmeticTitle(name)
		items = append(items, DiscoveredItem{
			Type:           pack.TypeDecoration,
			Name:           cleanName,
			Category:       ClassifyCosmeticCategory(pack.TypeDecoration, cleanName, sc.ID),
			Source:         sc.ID,
			SourcePriority: sc.Priority,
			RemoteURL:      normalized,
			StaticURL:      DiscordStaticPresetURL(normalized, maxSize),
			LikelyAnimated: anim,
		})
		if anim {
			rep.AnimatedCount++
		}
	}

	rep.Status = "ok"
	rep.ItemCount = len(items)
	rep.Note = "effects.json"
	return items, rep
}

func (c *Client) discoverHayanaga(ctx context.Context, sc SourceConfig) ([]DiscoveredItem, CheckReport) {
	if sc.Path != "" {
		if info, err := os.Stat(sc.Path); err == nil && info.IsDir() {
			return c.discoverLocalFolder(sc, false)
		}
	}
	rep := CheckReport{ID: sc.ID}
	repo := sc.Repo
	if repo == "" {
		repo = "Hayanaga/SillyTavern-AvatarDecorations-CSS"
	}
	subpath := strings.Trim(sc.Subpath, "/")
	if subpath == "" {
		subpath = "dc-decorations"
	}
	meta, err := c.FetchGitHubRepoMeta(ctx, repo)
	if err != nil {
		rep.Status = "failed"
		rep.Note = err.Error()
		return nil, rep
	}
	rep.UpdatedAt = FormatShortDate(meta.PushedAt)

	tree, err := c.FetchGitHubTree(ctx, repo, meta.DefaultBranch)
	if err != nil {
		// Fallback to raw AvatarDecorations.css (exempt from GitHub API 60/hr quota)
		cssURL := fmt.Sprintf("https://raw.githubusercontent.com/%s/%s/AvatarDecorations.css", repo, meta.DefaultBranch)
		cssData, cssStatus, cssErr := c.FetchBytes(ctx, cssURL, 512*1024)
		if cssErr == nil && cssStatus == http.StatusOK {
			seen := make(map[string]bool)
			var items []DiscoveredItem
			for _, m := range hayanagaCSSFileRe.FindAllStringSubmatch(string(cssData), -1) {
				file := strings.TrimSpace(m[1])
				if file == "" || seen[file] {
					continue
				}
				seen[file] = true
				rawURL := fmt.Sprintf("https://raw.githubusercontent.com/%s/%s/%s/%s", repo, meta.DefaultBranch, subpath, escapeGitHubPath(file))
				items = append(items, DiscoveredItem{
					Name:           pack.CleanDisplayName(file),
					Category:       "anime",
					Source:         sc.ID,
					SourcePriority: sc.Priority,
					RemoteURL:      rawURL,
					LikelyAnimated: true,
				})
			}
			if len(items) > 0 {
				rep.Status = "ok"
				rep.ItemCount = len(items)
				rep.AnimatedCount = len(items)
				rep.Note = "AvatarDecorations.css fallback"
				return items, rep
			}
		}
		rep.Status = "failed"
		rep.Note = err.Error()
		return nil, rep
	}

	prefix := subpath + "/"
	var items []DiscoveredItem
	for _, entry := range tree.Tree {
		if entry.Type != "blob" || !strings.HasPrefix(entry.Path, prefix) {
			continue
		}
		ext := strings.ToLower(filepath.Ext(entry.Path))
		if !allowedLocalExts[ext] {
			continue
		}
		rawURL := fmt.Sprintf("https://raw.githubusercontent.com/%s/%s/%s", repo, meta.DefaultBranch, escapeGitHubPath(entry.Path))
		items = append(items, DiscoveredItem{
			Name:           pack.CleanDisplayName(filepath.Base(entry.Path)),
			Category:       "anime",
			Source:         sc.ID,
			SourcePriority: sc.Priority,
			RemoteURL:      rawURL,
			LikelyAnimated: true, // dc-decorations ships animated APNGs; verified via acTL at fetch time
		})
	}

	rep.Status = "ok"
	rep.ItemCount = len(items)
	rep.AnimatedCount = len(items)
	rep.Note = "dc-decorations"
	return items, rep
}

func (c *Client) discoverDevRick(ctx context.Context, sc SourceConfig) ([]DiscoveredItem, CheckReport) {
	if sc.Path != "" {
		if info, err := os.Stat(sc.Path); err == nil && info.IsDir() {
			return c.discoverLocalFolder(sc, true)
		}
	}
	rep := CheckReport{ID: sc.ID}
	repo := sc.Repo
	if repo == "" {
		repo = "Dev-Rick-C137/Discord-Shop-Assets"
	}
	if meta, err := c.FetchGitHubRepoMeta(ctx, repo); err == nil && meta != nil {
		rep.UpdatedAt = FormatShortDate(meta.PushedAt)
	}
	rep.Status = "local-missing"
	rep.Note = "download shop archive locally and pass --source dev-rick:./folder"
	return nil, rep
}

func (c *Client) discoverProfileCord(ctx context.Context, sc SourceConfig, maxSize int) ([]DiscoveredItem, CheckReport) {
	// Prefer explicit local exported folder if provided and present.
	if sc.Path != "" {
		if info, err := os.Stat(sc.Path); err == nil && info.IsDir() {
			return c.discoverLocalFolder(sc, true)
		}
	}
	rep := CheckReport{ID: sc.ID, UpdatedAt: "live"}
	target := sc.URL
	if target == "" {
		target = "https://profilecord.com/discord-avatar-decoration-maker/"
	}

	data, status, err := c.FetchBytes(ctx, target, 2*1024*1024)
	if err != nil {
		rep.Status = "skipped"
		rep.Note = "unreachable: " + err.Error()
		return nil, rep
	}
	body := string(data)
	lower := strings.ToLower(body)
	if status == http.StatusForbidden || status == http.StatusServiceUnavailable ||
		strings.Contains(lower, "cf-browser-verification") ||
		strings.Contains(lower, "just a moment...") ||
		strings.Contains(lower, "challenge-platform") {
		rep.Status = "skipped"
		rep.Note = fmt.Sprintf("gated (HTTP %d); use --source profilecord:./local-dir", status)
		return nil, rep
	}
	if status != http.StatusOK {
		rep.Status = "skipped"
		rep.Note = fmt.Sprintf("HTTP %d; use --source profilecord:./local-dir", status)
		return nil, rep
	}

	seen := make(map[string]bool)
	var items []DiscoveredItem
	for _, m := range profileCordLinkRe.FindAllStringSubmatch(body, -1) {
		title := html.UnescapeString(strings.TrimSpace(m[1]))
		rawURL := html.UnescapeString(strings.TrimSpace(m[2]))
		normalized := NormalizeDiscordPresetURL(rawURL, maxSize)
		if normalized == "" || seen[normalized] {
			continue
		}
		seen[normalized] = true
		anim := IsLikelyAnimatedURL(normalized)
		cleanTitle := CleanCosmeticTitle(title)
		items = append(items, DiscoveredItem{
			Type:           pack.TypeDecoration,
			Name:           cleanTitle,
			Category:       ClassifyCosmeticCategory(pack.TypeDecoration, cleanTitle, sc.ID),
			Source:         sc.ID,
			SourcePriority: sc.Priority,
			RemoteURL:      normalized,
			StaticURL:      DiscordStaticPresetURL(normalized, maxSize),
			LikelyAnimated: anim,
		})
		if anim {
			rep.AnimatedCount++
		}
	}

	// Fallback regex if markup changed but preset CDN URLs remain public
	if len(items) == 0 {
		for _, rawURL := range discordPresetInlineRe.FindAllString(body, -1) {
			normalized := NormalizeDiscordPresetURL(html.UnescapeString(rawURL), maxSize)
			if normalized == "" || seen[normalized] {
				continue
			}
			seen[normalized] = true
			anim := IsLikelyAnimatedURL(normalized)
			items = append(items, DiscoveredItem{
				Type:           pack.TypeDecoration,
				Name:           pack.CleanDisplayName(filepath.Base(normalized)),
				Category:       "discord",
				Source:         sc.ID,
				SourcePriority: sc.Priority,
				RemoteURL:      normalized,
				StaticURL:      DiscordStaticPresetURL(normalized, maxSize),
				LikelyAnimated: anim,
			})
			if anim {
				rep.AnimatedCount++
			}
		}
	}

	if len(items) == 0 {
		rep.Status = "skipped"
		rep.Note = "no public catalog entries found; use --source profilecord:./local-dir"
		return nil, rep
	}
	rep.Status = "ok"
	rep.ItemCount = len(items)
	rep.Note = "public preset links"
	return items, rep
}

func (c *Client) discoverRemoteJSON(ctx context.Context, sc SourceConfig, maxSize int) ([]DiscoveredItem, CheckReport) {
	rep := CheckReport{ID: sc.ID, UpdatedAt: "remote"}
	data, status, err := c.FetchBytes(ctx, sc.URL, 4*1024*1024)
	if err != nil {
		rep.Status = "failed"
		rep.Note = err.Error()
		return nil, rep
	}
	if status != http.StatusOK {
		rep.Status = "failed"
		rep.Note = fmt.Sprintf("HTTP %d", status)
		return nil, rep
	}

	// Try Waluna pack.json object first
	var p pack.Pack
	if err := json.Unmarshal(data, &p); err == nil && len(p.Items) > 0 {
		var items []DiscoveredItem
		for _, it := range p.Items {
			resolved := resolveRelative(it.URL, p.BaseURL, sc.URL)
			resolved = NormalizeDiscordPresetURL(resolved, maxSize)
			items = append(items, DiscoveredItem{
				Name:           it.Name,
				Category:       it.Category,
				Source:         sc.ID,
				SourcePriority: sc.Priority,
				RemoteURL:      resolved,
				LikelyAnimated: it.Animated || IsLikelyAnimatedURL(resolved),
			})
			if it.Animated || IsLikelyAnimatedURL(resolved) {
				rep.AnimatedCount++
			}
		}
		rep.Status = "ok"
		rep.ItemCount = len(items)
		rep.Note = "pack.json"
		return items, rep
	}

	// Fallback: flat array [{ url, name|label, category }]
	var arr []struct {
		URL      string `json:"url"`
		Name     string `json:"name"`
		Label    string `json:"label"`
		Category string `json:"category"`
	}
	if err := json.Unmarshal(data, &arr); err != nil {
		rep.Status = "failed"
		rep.Note = "unrecognized JSON schema"
		return nil, rep
	}
	var items []DiscoveredItem
	for _, it := range arr {
		if strings.TrimSpace(it.URL) == "" {
			continue
		}
		resolved := NormalizeDiscordPresetURL(resolveRelative(it.URL, "", sc.URL), maxSize)
		name := strings.TrimSpace(it.Name)
		if name == "" {
			name = strings.TrimSpace(it.Label)
		}
		if name == "" {
			name = filepath.Base(resolved)
		}
		anim := IsLikelyAnimatedURL(resolved)
		items = append(items, DiscoveredItem{
			Name:           pack.CleanDisplayName(name),
			Category:       pack.Slugify(it.Category),
			Source:         sc.ID,
			SourcePriority: sc.Priority,
			RemoteURL:      resolved,
			LikelyAnimated: anim,
		})
		if anim {
			rep.AnimatedCount++
		}
	}
	rep.Status = "ok"
	rep.ItemCount = len(items)
	rep.Note = "json array"
	return items, rep
}

func escapeGitHubPath(p string) string {
	parts := strings.Split(p, "/")
	for i, seg := range parts {
		parts[i] = url.PathEscape(seg)
	}
	return strings.Join(parts, "/")
}

func resolveRelative(raw, baseURL, sourceURL string) string {
	if strings.HasPrefix(raw, "http://") || strings.HasPrefix(raw, "https://") {
		return raw
	}
	b := strings.TrimSpace(baseURL)
	if b != "" && !strings.HasSuffix(b, "/") {
		b += "/"
	}
	if b == "" {
		b = sourceURL
	}
	bu, err := url.Parse(b)
	if err != nil {
		return raw
	}
	rel, err := url.Parse(strings.TrimPrefix(raw, "/"))
	if err != nil {
		return raw
	}
	return bu.ResolveReference(rel).String()
}
