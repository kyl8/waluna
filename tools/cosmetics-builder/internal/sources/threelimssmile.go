package sources

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strings"

	"waluna/tools/cosmetics-builder/internal/pack"
)

const (
	DefaultThreeLimsCatalogURL = "https://raw.githubusercontent.com/3limssmile/Discord-Profile-Editor/main/editor/js/catalog.js"
	DefaultThreeLimsRepo       = "3limssmile/Discord-Profile-Editor"
)

// discordNameplatePalettes maps Discord's semantic palette names (used in collectibles-categories/v2
// and 3limssmile's catalog.js) to balanced dark-mode-safe hex accent colors.
var discordNameplatePalettes = map[string]string{
	"crimson":    "#e11d48",
	"berry":      "#d946ef",
	"sky":        "#38bdf8",
	"teal":       "#14b8a6",
	"forest":     "#22c55e",
	"bubble_gum": "#f472b6",
	"violet":     "#8b5cf6",
	"cobalt":     "#3b82f6",
	"clover":     "#10b981",
	"lemon":      "#eab308",
	"white":      "#e4e4e7",
	"blurple":    "#5865f2",
	"amber":      "#f59e0b",
	"rose":       "#fb7185",
	"indigo":     "#6366f1",
	"emerald":    "#10b981",
	"orange":     "#f97316",
	"pink":       "#ec4899",
	"purple":     "#a855f7",
	"blue":       "#3b82f6",
	"green":      "#22c55e",
	"red":        "#ef4444",
	"yellow":     "#eab308",
	"cyan":       "#06b6d4",
}

// MapDiscordPaletteColor converts a Discord palette token (e.g. "teal", "bubble_gum")
// or hex string into a normalized #rrggbb color.
func MapDiscordPaletteColor(raw string) string {
	key := strings.ToLower(strings.TrimSpace(raw))
	if strings.HasPrefix(key, "#") && (len(key) == 7 || len(key) == 4) {
		return key
	}
	if hex, ok := discordNameplatePalettes[key]; ok {
		return hex
	}
	return "#71717a"
}

// ThreeLimsCatalog mirrors editor/js/catalog.js from 3limssmile/Discord-Profile-Editor.
type ThreeLimsCatalog struct {
	Categories   []string             `json:"categories"`
	CategoriesEn []string             `json:"categoriesEn,omitempty"`
	Decorations  []ThreeLimsDeco      `json:"decorations"`
	Effects      []ThreeLimsEffect    `json:"effects"`
	Nameplates   []ThreeLimsNameplate `json:"nameplates"`
}

type ThreeLimsDeco struct {
	SKU   string `json:"s"`
	Name  string `json:"n"`
	NameE string `json:"ne,omitempty"`
	Asset string `json:"a"`
	Label string `json:"l,omitempty"`
	Cat   int    `json:"c"`
}

type ThreeLimsEffect struct {
	SKU     string            `json:"s"`
	Name    string            `json:"n"`
	NameE   string            `json:"ne,omitempty"`
	Label   string            `json:"l,omitempty"`
	Thumb   string            `json:"t,omitempty"`
	Reduced string            `json:"r,omitempty"`
	Cat     int               `json:"c"`
	Layers  []json.RawMessage `json:"e"`
}

type ThreeLimsNameplate struct {
	SKU     string `json:"s"`
	Name    string `json:"n"`
	NameE   string `json:"ne,omitempty"`
	Asset   string `json:"a"`
	Palette string `json:"p,omitempty"`
	Label   string `json:"l,omitempty"`
	Cat     int    `json:"c"`
}

// ExtractCatalogJSON strips the JS wrapper `window.DISCORD_CATALOG = {...};` if present
// and returns the clean JSON object bytes.
func ExtractCatalogJSON(raw []byte) ([]byte, error) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		return nil, fmt.Errorf("empty catalog payload")
	}
	if trimmed[0] == '{' {
		return trimmed, nil
	}
	start := bytes.IndexByte(trimmed, '{')
	end := bytes.LastIndexByte(trimmed, '}')
	if start < 0 || end <= start {
		return nil, fmt.Errorf("unable to locate JSON object in catalog.js")
	}
	return trimmed[start : end+1], nil
}

// ParseThreeLimsCatalog parses editor/js/catalog.js (or its archived JSON snapshot)
// into Waluna DiscoveredItems covering Avatar Decorations, Profile Effects, and Nameplates.
func ParseThreeLimsCatalog(raw []byte, sc SourceConfig, maxSize int) ([]DiscoveredItem, []byte, int, int, int, error) {
	jsonBytes, err := ExtractCatalogJSON(raw)
	if err != nil {
		return nil, nil, 0, 0, 0, err
	}
	var cat ThreeLimsCatalog
	if err := json.Unmarshal(jsonBytes, &cat); err != nil {
		return nil, nil, 0, 0, 0, fmt.Errorf("parse 3limssmile catalog JSON: %w", err)
	}
	if len(cat.Decorations) == 0 && len(cat.Effects) == 0 && len(cat.Nameplates) == 0 {
		return nil, nil, 0, 0, 0, fmt.Errorf("catalog contained 0 decorations, effects, and nameplates")
	}

	catName := func(idx int) string {
		if idx >= 0 && idx < len(cat.CategoriesEn) && strings.TrimSpace(cat.CategoriesEn[idx]) != "" {
			return strings.TrimSpace(cat.CategoriesEn[idx])
		}
		if idx >= 0 && idx < len(cat.Categories) && strings.TrimSpace(cat.Categories[idx]) != "" {
			return strings.TrimSpace(cat.Categories[idx])
		}
		return ""
	}

	var items []DiscoveredItem
	decCount, npCount, effCount := 0, 0, 0

	// 1. Avatar Decorations
	for _, d := range cat.Decorations {
		asset := strings.TrimSpace(d.Asset)
		if asset == "" {
			continue
		}
		name := pickEnglishOrNative(d.NameE, d.Name, d.SKU)
		cdnRaw := fmt.Sprintf("https://cdn.discordapp.com/avatar-decoration-presets/%s.png", asset)
		remoteURL := NormalizeDiscordPresetURL(cdnRaw, maxSize)
		staticURL := DiscordStaticPresetURL(remoteURL, maxSize)
		animated := strings.HasPrefix(strings.ToLower(asset), "a_")
		cleanTitle := CleanCosmeticTitle(name)
		hint := cleanTitle + " " + catName(d.Cat)
		items = append(items, DiscoveredItem{
			Type:           pack.TypeDecoration,
			Name:           cleanTitle,
			Category:       ClassifyCosmeticCategory(pack.TypeDecoration, hint, sc.ID),
			Source:         sc.ID,
			SourcePriority: sc.Priority,
			RemoteURL:      remoteURL,
			StaticURL:      staticURL,
			LikelyAnimated: animated,
		})
		decCount++
	}

	// 2. Profile Effects (multi-layer intro + loop timeline)
	for _, ef := range cat.Effects {
		layers := parseThreeLimsEffectLayers(ef.Layers)
		if len(layers) == 0 {
			continue
		}
		name := pickEnglishOrNative(ef.NameE, ef.Name, ef.SKU)
		cleanTitle := CleanCosmeticTitle(name)
		hint := cleanTitle + " " + catName(ef.Cat)
		staticURL := strings.TrimSpace(ef.Thumb)
		reducedURL := strings.TrimSpace(ef.Reduced)
		if staticURL == "" {
			staticURL = reducedURL
		}
		if reducedURL == "" {
			reducedURL = staticURL
		}
		items = append(items, DiscoveredItem{
			Type:             pack.TypeProfileEffect,
			EffectID:         strings.TrimSpace(ef.SKU),
			Name:             cleanTitle,
			Category:         ClassifyCosmeticCategory(pack.TypeProfileEffect, hint, sc.ID),
			Source:           sc.ID,
			SourcePriority:   sc.Priority,
			RemoteURL:        layers[0].URL,
			StaticURL:        staticURL,
			ReducedMotionURL: reducedURL,
			Layers:           layers,
			LikelyAnimated:   true,
		})
		effCount++
	}

	// 3. Nameplates
	for _, np := range cat.Nameplates {
		asset := strings.Trim(strings.TrimSpace(np.Asset), "/")
		if asset == "" {
			continue
		}
		name := pickEnglishOrNative(np.NameE, np.Name, np.SKU)
		cleanTitle := CleanCosmeticTitle(name)
		hint := cleanTitle + " " + catName(np.Cat)
		// Discord collectibles CDN hosts nameplate animated webm + static png under /assets/collectibles/<asset>/
		base := "https://cdn.discordapp.com/assets/collectibles/" + asset
		items = append(items, DiscoveredItem{
			Type:           pack.TypeNameplate,
			Name:           cleanTitle,
			Category:       ClassifyCosmeticCategory(pack.TypeNameplate, hint, sc.ID),
			Source:         sc.ID,
			SourcePriority: sc.Priority,
			RemoteURL:      base + "/asset.webm",
			StaticURL:      base + "/static.png",
			PaletteColor:   MapDiscordPaletteColor(np.Palette),
			LikelyAnimated: true,
		})
		npCount++
	}

	return items, jsonBytes, decCount, npCount, effCount, nil
}

// parseThreeLimsEffectLayers decodes the compact tuple format produced by 3limssmile's build_catalog.py:
// [src, loop(0|1), durationMs, startMs, loopDelayMs, zIndex, randomizedSources]
func parseThreeLimsEffectLayers(rawLayers []json.RawMessage) []DiscoveredEffectLayer {
	out := make([]DiscoveredEffectLayer, 0, len(rawLayers))
	for idx, raw := range rawLayers {
		var tuple []json.RawMessage
		if err := json.Unmarshal(raw, &tuple); err != nil || len(tuple) == 0 {
			continue
		}
		var src string
		if err := json.Unmarshal(tuple[0], &src); err != nil || strings.TrimSpace(src) == "" {
			continue
		}
		loop := false
		if len(tuple) > 1 {
			var loopNum int
			var loopBool bool
			if err := json.Unmarshal(tuple[1], &loopNum); err == nil {
				loop = loopNum != 0
			} else if err := json.Unmarshal(tuple[1], &loopBool); err == nil {
				loop = loopBool
			}
		}
		durationMs := 3000
		if len(tuple) > 2 {
			var v int
			if err := json.Unmarshal(tuple[2], &v); err == nil && v >= 0 {
				durationMs = v
			}
		}
		startMs := 0
		if len(tuple) > 3 {
			var v int
			if err := json.Unmarshal(tuple[3], &v); err == nil && v >= 0 {
				startMs = v
			}
		}
		loopDelayMs := 0
		if len(tuple) > 4 {
			var v int
			if err := json.Unmarshal(tuple[4], &v); err == nil && v >= 0 {
				loopDelayMs = v
			}
		}
		zOrder := idx + 1
		if len(tuple) > 5 {
			var v int
			if err := json.Unmarshal(tuple[5], &v); err == nil && v > 0 {
				zOrder = v
			}
		}
		pos := "intro"
		if loop {
			pos = "loop"
		}
		out = append(out, DiscoveredEffectLayer{
			URL:         strings.TrimSpace(src),
			ZOrder:      zOrder,
			StartMs:     startMs,
			DurationMs:  durationMs,
			Loop:        loop,
			LoopDelayMs: loopDelayMs,
			Position:    pos,
		})
	}
	return out
}

// ParseDiscordCollectiblesV2 ports 3limssmile/Discord-Profile-Editor's tools/build_catalog.py
// directly in pure Go so Waluna can rebuild the exact same catalog independently from either:
//   - a raw GET /api/v9/collectibles-categories/v2 JSON response (`{ "categories": [...] }`), or
//   - a `_capture/capture.json` wrapper (`{ "grab": { "...collectibles-categories...": "<json>" } }`).
func ParseDiscordCollectiblesV2(raw []byte, sc SourceConfig, maxSize int) ([]DiscoveredItem, []byte, int, int, int, error) {
	payload := bytes.TrimSpace(raw)
	if len(payload) == 0 {
		return nil, nil, 0, 0, 0, fmt.Errorf("empty collectibles payload")
	}

	// Unwrap _capture/capture.json if present (matching build_catalog.py).
	var captureWrap struct {
		Grab map[string]string `json:"grab"`
	}
	if err := json.Unmarshal(payload, &captureWrap); err == nil && len(captureWrap.Grab) > 0 {
		for k, v := range captureWrap.Grab {
			if strings.Contains(strings.ToLower(k), "collectibles-categories") && strings.TrimSpace(v) != "" {
				payload = []byte(v)
				break
			}
		}
	}

	var apiResp struct {
		Categories []struct {
			Name     string `json:"name"`
			Products []struct {
				Name           string `json:"name"`
				Type           int    `json:"type"`
				BundledProducts []struct {
					SKUID string `json:"sku_id"`
					Name  string `json:"name"`
				} `json:"bundled_products"`
				Items []struct {
					SKUID              string `json:"sku_id"`
					Type               int    `json:"type"`
					Title              string `json:"title"`
					Asset              string `json:"asset"`
					Label              string `json:"label"`
					Palette            string `json:"palette"`
					AccessibilityLabel string `json:"accessibilityLabel"`
					ThumbnailPreview   string `json:"thumbnailPreviewSrc"`
					ReducedMotion      string `json:"reducedMotionSrc"`
					Effects            []struct {
						Src        string `json:"src"`
						Loop       bool   `json:"loop"`
						Duration   int    `json:"duration"`
						Start      int    `json:"start"`
						LoopDelay  int    `json:"loopDelay"`
						ZIndex     int    `json:"zIndex"`
					} `json:"effects"`
				} `json:"items"`
			} `json:"products"`
		} `json:"categories"`
	}
	if err := json.Unmarshal(payload, &apiResp); err != nil {
		return nil, nil, 0, 0, 0, fmt.Errorf("parse collectibles-categories/v2 JSON: %w", err)
	}
	if len(apiResp.Categories) == 0 {
		return nil, nil, 0, 0, 0, fmt.Errorf("collectibles-categories/v2 JSON has 0 categories")
	}

	compact := ThreeLimsCatalog{
		Categories:   make([]string, 0, len(apiResp.Categories)),
		CategoriesEn: make([]string, 0, len(apiResp.Categories)),
	}
	seenDec := make(map[string]bool)
	seenEff := make(map[string]bool)
	seenNP := make(map[string]bool)

	for ci, cat := range apiResp.Categories {
		compact.Categories = append(compact.Categories, cat.Name)
		compact.CategoriesEn = append(compact.CategoriesEn, cat.Name)
		for _, prod := range cat.Products {
			bundled := make(map[string]string, len(prod.BundledProducts))
			for _, bp := range prod.BundledProducts {
				if bp.SKUID != "" && bp.Name != "" {
					bundled[bp.SKUID] = bp.Name
				}
			}
			for _, it := range prod.Items {
				sku := strings.TrimSpace(it.SKUID)
				if sku == "" {
					continue
				}
				name := bundled[sku]
				if name == "" {
					if prod.Type == 1000 && strings.TrimSpace(it.Title) != "" {
						name = it.Title
					} else {
						name = prod.Name
					}
				}
				switch it.Type {
				case 0: // Avatar decoration
					if seenDec[sku] || strings.TrimSpace(it.Asset) == "" {
						continue
					}
					seenDec[sku] = true
					compact.Decorations = append(compact.Decorations, ThreeLimsDeco{
						SKU:   sku,
						Name:  name,
						NameE: name,
						Asset: it.Asset,
						Label: it.Label,
						Cat:   ci,
					})
				case 1: // Profile effect
					if seenEff[sku] || len(it.Effects) == 0 {
						continue
					}
					seenEff[sku] = true
					effName := strings.TrimSpace(it.Title)
					if effName == "" {
						effName = name
					}
					rawLayers := make([]json.RawMessage, 0, len(it.Effects))
					for _, layer := range it.Effects {
						if strings.TrimSpace(layer.Src) == "" {
							continue
						}
						loopInt := 0
						if layer.Loop {
							loopInt = 1
						}
						z := layer.ZIndex
						if z == 0 {
							z = 100
						}
						b, err := json.Marshal([]any{
							layer.Src,
							loopInt,
							layer.Duration,
							layer.Start,
							layer.LoopDelay,
							z,
							[]string{},
						})
						if err == nil {
							rawLayers = append(rawLayers, b)
						}
					}
					if len(rawLayers) == 0 {
						continue
					}
					compact.Effects = append(compact.Effects, ThreeLimsEffect{
						SKU:     sku,
						Name:    effName,
						NameE:   effName,
						Label:   it.AccessibilityLabel,
						Thumb:   it.ThumbnailPreview,
						Reduced: it.ReducedMotion,
						Cat:     ci,
						Layers:  rawLayers,
					})
				case 2: // Nameplate
					if seenNP[sku] || strings.TrimSpace(it.Asset) == "" {
						continue
					}
					seenNP[sku] = true
					compact.Nameplates = append(compact.Nameplates, ThreeLimsNameplate{
						SKU:     sku,
						Name:    name,
						NameE:   name,
						Asset:   it.Asset,
						Palette: it.Palette,
						Label:   it.Label,
						Cat:     ci,
					})
				}
			}
		}
	}

	compactJSON, err := json.Marshal(compact)
	if err != nil {
		return nil, nil, 0, 0, 0, err
	}
	return ParseThreeLimsCatalog(compactJSON, sc, maxSize)
}

func (c *Client) discoverThreeLimsSmile(ctx context.Context, sc SourceConfig, maxSize int) ([]DiscoveredItem, CheckReport) {
	rep := CheckReport{ID: sc.ID}
	var raw []byte
	var err error
	fromSnapshot := ""

	if sc.Path != "" {
		raw, err = os.ReadFile(sc.Path)
		rep.UpdatedAt = "local"
	} else {
		repo := sc.Repo
		if repo == "" {
			repo = DefaultThreeLimsRepo
		}
		if meta, merr := c.FetchGitHubRepoMeta(ctx, repo); merr == nil && meta != nil {
			rep.UpdatedAt = FormatShortDate(meta.PushedAt)
		}
		targetURL := sc.URL
		if targetURL == "" {
			targetURL = DefaultThreeLimsCatalogURL
		}
		var status int
		raw, status, err = c.FetchBytes(ctx, targetURL, 8*1024*1024)
		if err == nil && status != http.StatusOK {
			err = fmt.Errorf("HTTP %d", status)
		}
		if err != nil && c.FallbackSnapshot != nil {
			if snapData, snapPath, ok := c.FallbackSnapshot(sc.ID); ok {
				raw = snapData
				err = nil
				fromSnapshot = snapPath
				rep.UpdatedAt = "backup"
			}
		}
	}
	if err != nil {
		rep.Status = "failed"
		rep.Note = err.Error()
		return nil, rep
	}

	// Support both compacted catalog.js AND raw Discord collectibles-categories/v2 capture JSON.
	items, snapJSON, decCount, npCount, effCount, parseErr := ParseThreeLimsCatalog(raw, sc, maxSize)
	if parseErr != nil {
		items, snapJSON, decCount, npCount, effCount, parseErr = ParseDiscordCollectiblesV2(raw, sc, maxSize)
	}
	if parseErr != nil {
		rep.Status = "failed"
		rep.Note = parseErr.Error()
		return nil, rep
	}

	if c.OnSnapshot != nil && len(snapJSON) > 0 && fromSnapshot == "" {
		c.OnSnapshot(sc.ID, snapJSON)
	}

	rep.Status = "ok"
	rep.ItemCount = len(items)
	rep.DecorationCount = decCount
	rep.NameplateCount = npCount
	rep.ProfileEffectCount = effCount
	for _, it := range items {
		if it.LikelyAnimated {
			rep.AnimatedCount++
		}
	}
	if fromSnapshot != "" {
		rep.Note = fmt.Sprintf("offline backup snapshot (%d dec, %d eff, %d plates)", decCount, effCount, npCount)
	} else {
		rep.Note = fmt.Sprintf("catalog.js (%d dec, %d eff, %d plates)", decCount, effCount, npCount)
	}
	return items, rep
}

func (c *Client) discoverDiscordCapture(ctx context.Context, sc SourceConfig, maxSize int) ([]DiscoveredItem, CheckReport) {
	rep := CheckReport{ID: sc.ID, UpdatedAt: "local"}
	var raw []byte
	var err error
	if sc.Path != "" {
		raw, err = os.ReadFile(sc.Path)
	} else if sc.URL != "" {
		var status int
		raw, status, err = c.FetchBytes(ctx, sc.URL, 16*1024*1024)
		if err == nil && status != http.StatusOK {
			err = fmt.Errorf("HTTP %d", status)
		}
		rep.UpdatedAt = "remote"
	} else {
		rep.Status = "skipped"
		rep.Note = "no capture path or URL configured"
		return nil, rep
	}
	if err != nil {
		rep.Status = "failed"
		rep.Note = err.Error()
		return nil, rep
	}
	items, snapJSON, decCount, npCount, effCount, perr := ParseDiscordCollectiblesV2(raw, sc, maxSize)
	if perr != nil {
		rep.Status = "failed"
		rep.Note = perr.Error()
		return nil, rep
	}
	if c.OnSnapshot != nil && len(snapJSON) > 0 {
		c.OnSnapshot(sc.ID, snapJSON)
	}
	rep.Status = "ok"
	rep.ItemCount = len(items)
	rep.DecorationCount = decCount
	rep.NameplateCount = npCount
	rep.ProfileEffectCount = effCount
	for _, it := range items {
		if it.LikelyAnimated {
			rep.AnimatedCount++
		}
	}
	rep.Note = fmt.Sprintf("collectibles-categories/v2 (%d dec, %d eff, %d plates)", decCount, effCount, npCount)
	return items, rep
}

func pickEnglishOrNative(en, native, fallback string) string {
	if s := strings.TrimSpace(en); s != "" {
		return s
	}
	if s := strings.TrimSpace(native); s != "" {
		return s
	}
	return strings.TrimSpace(fallback)
}
