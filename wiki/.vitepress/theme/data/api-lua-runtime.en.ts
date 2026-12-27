import { lua, p, r, type ApiEntry } from "./api-types";

export const luaRuntimeEntriesEn: ApiEntry[] = [
	lua({
		slug: "waluna-plugin",
		kind: "table",
		module: "waluna.plugin",
		category: "Metadata",
		name: "waluna.plugin",
		title: "Plugin identity",
		signature: "waluna.plugin: { id, name, version }",
		permission: "None (always available)",
		summary: "Read-only table containing the basic metadata of the loaded plugin.",
		behavior:
			"The runtime populates this table with id, name, and version from plugin.json. Namespaces that require permissions remain exposed as proxies that throw missing plugin permission '<perm>' when called without the corresponding permission.",
		params: [],
		returns: [
			r("string", "Plugin ID defined in plugin.json.", "id"),
			r("string", "Display name of the plugin.", "name"),
			r("string", "Semantic version declared in the manifest.", "version"),
		],
		example: `local plugin = waluna.plugin
local identifier = plugin.id
local version = plugin.version`,
		usage:
			"Use this to build slot IDs, storage keys, or log messages without repeating strings from the manifest.",
		integration:
			"Available before any hook is invoked and does not appear in the log file or storage. The ID also names the folder under plugin-storage and the file under logs/plugins.",
	}),
	lua({
		slug: "waluna-log-debug",
		kind: "function",
		module: "waluna.log",
		category: "Metadata",
		name: "waluna.log.debug",
		title: "Write debug log",
		signature: "waluna.log.debug(value: any): nil",
		permission: "log:write",
		summary: "Writes a DEBUG-level line to the plugin log.",
		behavior:
			"The given value is converted to JSON and appended as a line to the plugin log file. Values that cannot be serialized become a fallback object with a message key. The file is compacted automatically when it exceeds the configured limit, 256 KiB by default.",
		params: [p("value", "any", "Lua value converted to JSON and written to the log line.", true)],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.log.debug({ step = "fetch", attempt = 1 })`,
		usage:
			"Useful for temporary flow details, such as an incoming payload or a call result before data normalization.",
		integration:
			"Appears in the plugin log at logs/plugins/<plugin_id>.log and on the GET /plugins/:id/logs route. The DEBUG level is visible in the app when the plugin log viewer is open.",
	}),
	lua({
		slug: "waluna-log-info",
		kind: "function",
		module: "waluna.log",
		category: "Metadata",
		name: "waluna.log.info",
		title: "Write info log",
		signature: "waluna.log.info(value: any): nil",
		permission: "log:write",
		summary: "Writes an INFO-level line to the plugin log.",
		behavior:
			"Converts the value to JSON and appends it to the plugin log with the current timestamp. This is the level used by initialization and lifecycle examples.",
		params: [p("value", "any", "Lua value converted to JSON and written to the log line.", true)],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.log.info({ event = "plugin_loaded", version = waluna.plugin.version })`,
		usage:
			"Use in on_app_start, on_settings_change, and key state transitions to make log diagnostics easier.",
		integration:
			"The line is written to logs/plugins/<plugin_id>.log and can be read via GET /plugins/:id/logs. Uses the same line-delimited JSON format as storage.",
	}),
	lua({
		slug: "waluna-log-warn",
		kind: "function",
		module: "waluna.log",
		category: "Metadata",
		name: "waluna.log.warn",
		title: "Write warning log",
		signature: "waluna.log.warn(value: any): nil",
		permission: "log:write",
		summary: "Writes a WARN-level line to the plugin log.",
		behavior:
			"Serializes the value to JSON and appends it to the plugin log. Use when an unexpected condition was handled without interrupting the hook.",
		params: [p("value", "any", "Lua value converted to JSON and written to the log line.", true)],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.log.warn({ step = "sync", reason = "empty response" })`,
		usage:
			"Suitable for missing data, suboptimal HTTP responses, or fallbacks applied during execution.",
		integration:
			"Stored in the same logs/plugins/<plugin_id>.log file as the other levels and exposed by GET /plugins/:id/logs filtered by lines.",
	}),
	lua({
		slug: "waluna-log-error",
		kind: "function",
		module: "waluna.log",
		category: "Metadata",
		name: "waluna.log.error",
		title: "Write error log",
		signature: "waluna.log.error(value: any): nil",
		permission: "log:write",
		summary: "Writes an ERROR-level line to the plugin log.",
		behavior:
			"Serializes the value to JSON and appends it to the plugin log. Unlike throwing an error, it only records the failure and lets the hook continue or return normally.",
		params: [p("value", "any", "Lua value converted to JSON and written to the log line.", true)],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.log.error({ step = "player", error = "missing audio track" })`,
		usage:
			"Use when catching integration or validation failures that must be logged without breaking plugin startup.",
		integration:
			"Output goes to logs/plugins/<plugin_id>.log and appears in GET /plugins/:id/logs. Unhandled failures in the runtime itself also write lines to the same file.",
	}),
	lua({
		slug: "waluna-time-now",
		kind: "function",
		module: "waluna.time",
		category: "Metadata",
		name: "waluna.time.now",
		title: "Current time in Unix seconds",
		signature: "waluna.time.now(): integer",
		permission: "time:read",
		summary: "Returns the current timestamp in seconds since 1970 UTC.",
		behavior:
			"Reads the system clock at call time and returns an integer in Unix seconds, without milliseconds.",
		params: [],
		returns: [r("integer", "Unix timestamp in seconds.", "return")],
		example: `local now = waluna.time.now()
waluna.storage.set("last_access", now)`,
		usage:
			"Use to timestamp sessions, measure simple intervals, and populate startTimestamp on Discord RPC activities.",
		integration:
			"Pairs with createdAt timestamps from UI events and updatedAt/createdAt fields in the library and schedules.",
	}),
	lua({
		slug: "waluna-storage-get",
		kind: "function",
		module: "waluna.storage",
		category: "Metadata",
		name: "waluna.storage.get",
		title: "Read value from plugin storage",
		signature: "waluna.storage.get(key: string): any",
		permission: "storage:read",
		summary: "Reads a persisted JSON value from the plugin's private storage.",
		behavior:
			"The key is sanitized into the file <storage_dir>/<key>.json. Only A-Z, a-z, 0-9, hyphen, underscore, and dot characters are kept; everything else becomes an underscore. Empty keys or keys made of dots and double-dot sequences are rejected. Missing files or invalid JSON return nil.",
		params: [p("key", "string", "Key of the value in plugin storage.", true)],
		returns: [r("any | nil", "JSON value converted to Lua, or nil if the key does not exist yet.", "return")],
		example: `local state = waluna.storage.get("session") or { count = 0 }
local total = state.count`,
		usage:
			"Use to keep state across hook executions, such as counters, local preferences, and sync markers.",
		integration:
			"Files live in plugin-storage/<plugin_id>/ and appear in GET /plugins/:id/storage. Storage is separate from plugin.json and is not served as a static asset.",
	}),
	lua({
		slug: "waluna-storage-set",
		kind: "function",
		module: "waluna.storage",
		category: "Metadata",
		name: "waluna.storage.set",
		title: "Write value to plugin storage",
		signature: "waluna.storage.set(key: string, value: any): nil",
		permission: "storage:write",
		summary: "Persists a JSON value in the plugin's private storage.",
		behavior:
			"Converts the value to JSON, creates the plugin storage directory if needed, and writes <storage_dir>/<key>.json. The same key sanitization as storage.get is applied.",
		params: [
			p("key", "string", "Key for the JSON file inside plugin storage.", true),
			p("value", "any", "JSON-serializable Lua value.", true),
		],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.storage.set("session", {
  count = 2,
  lastKey = "154587:1",
  updatedAt = waluna.time.now()
})`,
		usage:
			"Store small, serializable data. For large or binary data, use waluna.assets.write_bytes inside the plugin folder.",
		integration:
			"The file appears at plugin-storage/<plugin_id>/<key>.json and can be inspected via GET /plugins/:id/storage. Writes inside the on_plugin_disabled hook remain available until the call completes.",
	}),
	lua({
		slug: "waluna-ui-toast",
		kind: "function",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.toast",
		title: "Show app toast",
		signature: "waluna.ui.toast(options: ToastOptions): { id, createdAt }",
		permission: "ui:toast",
		summary: "Publishes a toast notification to the UI and returns the created event metadata.",
		behavior:
			"The message key is required and must be a string. title is optional. kind accepts info, success, warning, or error; any other value falls back to info. durationMs or duration_ms sets the duration in milliseconds, defaulting to 4000. The payload is validated against the event bus byte limit and the ui.toast event is published.",
		params: [
			p("message", "string", "Main toast text.", true),
			p("title", "string", "Optional title displayed above the message."),
			p("kind", "info | success | warning | error", "Visual style of the toast. Invalid values fall back to info."),
			p("durationMs | duration_ms", "integer", "Duration in milliseconds. Default: 4000."),
		],
		returns: [
			r("string", "ID of the published toast event.", "id"),
			r("integer", "Unix timestamp in milliseconds when the event was created.", "createdAt"),
		],
		example: `waluna.ui.toast({
  title = "Goal reached",
  message = "3 episodes in this session.",
  kind = "success",
  durationMs = 4000
})`,
		usage:
			"Use for quick confirmations of user actions or when the plugin wants to announce a milestone without opening a modal.",
		integration:
			"The toast originates from the ui.toast event on the PluginManager bus and is consumed by the UI. The payload obeys the default 16 KiB per-event limit.",
	}),
	lua({
		slug: "waluna-ui-emit",
		kind: "function",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.emit",
		title: "Emit UI event",
		signature: "waluna.ui.emit(eventName: string, payload?: any): { id, createdAt }",
		permission: "ui:event",
		summary: "Publishes a custom event on the interface event bus.",
		behavior:
			"The name is trimmed of leading and trailing whitespace, cannot be empty, and must stay within the configured 96-character limit. The optional payload is converted to JSON; nil becomes null. The serialized size cannot exceed the 16 KiB bus limit. Publishes ui.event with the name and payload.",
		params: [
			p("eventName", "string", "Event name, up to 96 characters by default.", true),
			p("payload", "any", "Optional JSON payload. nil is sent as null."),
		],
		returns: [
			r("string", "ID of the published event.", "id"),
			r("integer", "Unix timestamp in milliseconds when the event was created.", "createdAt"),
		],
		example: `waluna.ui.emit("session-tracker:goal", { count = 3, goal = 3 })`,
		usage:
			"Use to trigger UI actions tied to player buttons, sidebar items, or anime actions registered by the plugin.",
		integration:
			"The ui.event entry is stored in the PluginManager event ring buffer and can be read via GET /plugins/events. This is the same channel used by slot command and event fields.",
	}),
	lua({
		slug: "waluna-ui-add-sidebar-item",
		kind: "function",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.add_sidebar_item",
		title: "Add sidebar item",
		signature: "waluna.ui.add_sidebar_item(options: SlotOptions): PluginUiSlot",
		permission: "ui:slot",
		summary: "Registers a sidebar item owned by the plugin.",
		behavior:
			"Validates id as an identifier up to 80 characters using A-Z, a-z, 0-9, hyphen, underscore, and dot. label is required. Accepts title, icon, route, command, event, placement, badge, and payload. Registers the slot with kind sidebar.item and returns the normalized slot including pluginId.",
		params: [
			p("id", "string", "Stable slot identifier.", true),
			p("label", "string", "Text displayed on the item.", true),
			p("title", "string", "Tooltip or auxiliary title."),
			p("icon", "string", "Icon name used by the UI."),
			p("route", "string", "Internal route opened on click."),
			p("command", "string", "Command sent to the app on click."),
			p("event", "string", "Event emitted on click."),
			p("placement", "string", "Suggested region for placing the item."),
			p("badge", "string", "Short badge text."),
			p("payload", "any", "Extra data attached to the slot."),
		],
		returns: [
			r("string", "Slot ID.", "id"),
			r("string", "ID of the plugin that owns the slot.", "pluginId"),
			r("string", "Registered kind, always sidebar.item.", "kind"),
			r("string", "Text displayed on the item.", "label"),
			r("object", "Normalized optional fields and payload.", "fields"),
		],
		example: `waluna.ui.add_sidebar_item({
  id = "session-tracker-badge",
  label = "Session",
  icon = "clock",
  route = "/library",
  badge = "0"
})`,
		usage:
			"Use to give the plugin a persistent entry point. Combine with waluna.ui.set_badge to update the counter without recreating the item.",
		integration:
			"Slots live in the in-memory UiRegistry and are exposed to the UI alongside plugin events. Register them in on_app_start; reloading the plugin clears old slots.",
	}),
	lua({
		slug: "waluna-ui-add-player-button",
		kind: "function",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.add_player_button",
		title: "Add player button",
		signature: "waluna.ui.add_player_button(options: SlotOptions): PluginUiSlot",
		permission: "ui:slot",
		summary: "Registers a button in the player control bar.",
		behavior:
			"Applies the same slot validations as add_sidebar_item and stores the slot with kind player.button. Accepts id, label, title, icon, route, command, event, placement, badge, and payload.",
		params: [
			p("id", "string", "Stable button identifier.", true),
			p("label", "string", "Button text and accessible label.", true),
			p("title", "string", "Button tooltip."),
			p("icon", "string", "Icon name."),
			p("route", "string", "Internal route triggered by the button."),
			p("command", "string", "Command sent to the app."),
			p("event", "string", "Event emitted on click."),
			p("placement", "string", "Suggested group or position."),
			p("badge", "string", "Optional badge."),
			p("payload", "any", "Extra slot data."),
		],
		returns: [
			r("string", "Slot ID.", "id"),
			r("string", "ID of the owning plugin.", "pluginId"),
			r("string", "Registered kind, always player.button.", "kind"),
			r("string", "Button label.", "label"),
			r("object", "Normalized optional fields and payload.", "fields"),
		],
		example: `waluna.ui.add_player_button({
  id = "session-tracker-mark",
  label = "Bookmark",
  icon = "bookmark",
  event = "session-tracker:mark"
})`,
		usage:
			"Ideal for actions tied to the currently playing episode, such as marking as watched, favoriting, or opening a helper panel.",
		integration:
			"The button appears while the player UI is active, and clicks arrive via the declared event or command. The slot is removed when the plugin is disabled or reloaded.",
	}),
	lua({
		slug: "waluna-ui-add-anime-action",
		kind: "function",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.add_anime_action",
		title: "Add anime action",
		signature: "waluna.ui.add_anime_action(options: SlotOptions): PluginUiSlot",
		permission: "ui:slot",
		summary: "Registers an extra action on an anime's details page.",
		behavior:
			"Validates the same slot fields and registers it with kind anime.action. The UI renders the slot in anime context menus and action bars, dispatching route, command, or event depending on which field is set.",
		params: [
			p("id", "string", "Stable action identifier.", true),
			p("label", "string", "Action text.", true),
			p("title", "string", "Description or tooltip."),
			p("icon", "string", "Icon name."),
			p("route", "string", "Internal route opened by the action."),
			p("command", "string", "Command sent to the app."),
			p("event", "string", "Event emitted by the action."),
			p("placement", "string", "Display context."),
			p("badge", "string", "Optional badge."),
			p("payload", "any", "Extra slot data."),
		],
		returns: [
			r("string", "Slot ID.", "id"),
			r("string", "ID of the owning plugin.", "pluginId"),
			r("string", "Registered kind, always anime.action.", "kind"),
			r("string", "Action label.", "label"),
			r("object", "Normalized optional fields and payload.", "fields"),
		],
		example: `waluna.ui.add_anime_action({
  id = "session-tracker-open",
  label = "Open session",
  icon = "sparkles",
  route = "/library"
})`,
		usage:
			"Use to add shortcuts in the context of an anime, such as opening a plugin panel or invoking a Waluna command.",
		integration:
			"Follows the same lifecycle as other slots in UiRegistry. The payload is available for the UI to interpret alongside the current anime.",
	}),
	lua({
		slug: "waluna-ui-set-badge",
		kind: "function",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.set_badge",
		title: "Update slot badge",
		signature: "waluna.ui.set_badge(id: string, badge: string | nil): boolean",
		permission: "ui:slot",
		summary: "Sets or clears the badge on one of the plugin's own slots.",
		behavior:
			"Finds the slot by ID among the current plugin's slots. When badge is a string, it replaces the text; when nil, it removes the badge. Returns true if a plugin slot was updated, and false if the ID does not exist.",
		params: [
			p("id", "string", "ID of the slot registered by the plugin.", true),
			p("badge", "string | nil", "New badge text, or nil to clear.", true),
		],
		returns: [r("boolean", "true when the slot was found and updated; false otherwise.", "return")],
		example: `waluna.ui.set_badge("session-tracker-badge", "4")
waluna.ui.set_badge("session-tracker-badge", nil)`,
		usage:
			"Update counters in real time inside on_stream_started or on_plugin_disabled without recreating the sidebar item.",
		integration:
			"Only affects slots owned by the same plugin; IDs from other plugins are ignored. The UI receives the update through the PluginManager slot state.",
	}),
	lua({
		slug: "waluna-ui-open-modal",
		kind: "function",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.open_modal",
		title: "Open modal",
		signature: "waluna.ui.open_modal(options: ModalOptions): { id, createdAt }",
		permission: "ui:modal",
		summary: "Publishes an event to open a plugin-controlled modal.",
		behavior:
			"Converts the options table to JSON and publishes ui.modal.open on the event bus. The payload typically includes id, title, and body, or custom fields interpreted by the plugin UI. Returns the created event ID and timestamp.",
		params: [p("options", "table", "Modal data, including id and content to display.", true)],
		returns: [
			r("string", "ID of the ui.modal.open event.", "id"),
			r("integer", "Unix timestamp in milliseconds.", "createdAt"),
		],
		example: `waluna.ui.open_modal({
  id = "session-tracker-details",
  title = "Current session",
  body = "2 episodes watched"
})`,
		usage:
			"Use to open informational panels or small forms when the plugin needs more space than a toast.",
		integration:
			"The UI renders the modal from the event. Close it with waluna.ui.close_modal using the same id to release UI state.",
	}),
	lua({
		slug: "waluna-ui-close-modal",
		kind: "function",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.close_modal",
		title: "Close modal",
		signature: "waluna.ui.close_modal(id?: string): nil",
		permission: "ui:modal",
		summary: "Publishes an event to close a modal.",
		behavior:
			"Publishes ui.modal.close with payload { id }. When id is omitted, the field is sent as null and the UI can close the plugin's active modal. Returns nil.",
		params: [p("id", "string", "ID of the modal to close. Optional.")],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.ui.close_modal("session-tracker-details")
waluna.ui.close_modal()`,
		usage:
			"Call after completing an action started by open_modal or inside on_plugin_disabled to ensure no modal remains open.",
		integration:
			"Closing is also coordinated via the PluginManager event bus. Use the same ID passed to open_modal for targeted dismissal.",
	}),
	lua({
		slug: "waluna-ui-set-style",
		kind: "function",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.set_style",
		title: "Inject plugin CSS",
		signature: "waluna.ui.set_style(id: string, css: string): boolean",
		permission: "ui:style or ui:theme",
		summary: "Registers a plugin stylesheet and publishes the update.",
		behavior:
			"id becomes a normalized identifier up to 80 characters and css is capped at 256 KiB. The stylesheet is stored in UiRegistry and the ui.style.updated event is published with the new CSS. Returns true when applied.",
		params: [
			p("id", "string", "ID of the style block within the plugin.", true),
			p("css", "string", "CSS text up to 256 KiB.", true),
		],
		returns: [r("boolean", "true when the style was registered.", "return")],
		example: `waluna.ui.set_style("session-tracker-theme", \`:root {
  --session-tracker-accent: #61afef;
}\`)`,
		usage:
			"Use for lightweight themes or visual highlights tied to plugin settings. Prefer clear scopes and CSS variables to avoid affecting the rest of the interface.",
		integration:
			"Styles stay active in the UI while the plugin is enabled. Remove them in on_plugin_disabled with waluna.ui.clear_style. The ui:theme permission acts as an alias for ui:style.",
	}),
	lua({
		slug: "waluna-ui-clear-style",
		kind: "function",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.clear_style",
		title: "Remove plugin CSS",
		signature: "waluna.ui.clear_style(id?: string): boolean",
		permission: "ui:style or ui:theme",
		summary: "Removes a registered plugin stylesheet or clears the default style.",
		behavior:
			"Without an argument, uses the ID default. Removes the block from UiRegistry, publishes ui.style.updated with css set to null if something was removed, and returns true when a style with that ID existed. Otherwise returns false.",
		params: [p("id", "string", "Style ID. Default: default.")],
		returns: [r("boolean", "true when a style was removed; false if it did not exist.", "return")],
		example: `waluna.ui.set_style("default", "body { background: #0c0c0e; }")
waluna.ui.clear_style()
waluna.ui.clear_style("session-tracker-theme")`,
		usage:
			"Use in on_plugin_disabled and whenever a visual option is turned off in plugin settings.",
		integration:
			"Removal publishes the same ui.style.updated event with css null so the UI strips the style tag. Accepts either ui:style or ui:theme permission.",
	}),
	lua({
		slug: "waluna-ui-register-settings",
		kind: "function",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.register_settings",
		title: "Register settings screen",
		signature: "waluna.ui.register_settings(schema: PluginSettingsSchema): PluginSettingsSchema",
		permission: "ui:settings",
		summary: "Declares the settings schema displayed on the plugin's settings screen.",
		behavior:
			"The schema accepts title, description, livePreview, and fields. Each field has an identifier id up to 80 characters, type among boolean, select, text, number, and range, a required label, and optional description, default, layout, placeholder, min, max, and step. Select options use { value, label, description?, badge?, preview? }. The default title is Settings and the normalized schema is returned.",
		params: [
			p("schema.title", "string", "Title of the settings screen. Default: Settings."),
			p("schema.description", "string", "Description displayed at the top."),
			p("schema.livePreview", "boolean", "Indicates whether the UI can apply changes while editing."),
			p("schema.fields", "array", "List of fields with id, type, label, and type-specific options.", true),
		],
		returns: [
			r("object", "Normalized schema with title, description, livePreview, and fields.", "schema"),
		],
		example: `waluna.ui.register_settings({
  title = "Session Tracker",
  description = "Configure the binge alert.",
  fields = {
    { id = "goal", type = "number", label = "Episode goal", default = 3, min = 1, max = 24, step = 1 },
    { id = "notify", type = "boolean", label = "Show toast", default = true },
    { id = "mode", type = "select", label = "Mode", default = "a", options = { { value = "a", label = "A" } } }
  }
})`,
		usage:
			"Register once in on_app_start. Values saved by the user can be read later with waluna.ui.get_settings.",
		integration:
			"The schema is held in UiRegistry and the UI saves values to plugin-storage/<plugin_id>/settings.json. The on_settings_change hook receives the payload with updated values.",
	}),
	lua({
		slug: "waluna-ui-get-settings",
		kind: "function",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.get_settings",
		title: "Read plugin settings",
		signature: "waluna.ui.get_settings(): table",
		permission: "ui:settings",
		summary: "Returns the current values of the plugin's settings.",
		behavior:
			"Loads the defaults declared in the registered schema and overlays the values from the JSON object saved in <storage_dir>/settings.json. Returns a Lua table ready to read.",
		params: [],
		returns: [r("table", "Map containing the plugin's setting values.", "return")],
		example: `local cfg = waluna.ui.get_settings()
local goal = tonumber(cfg.goal) or 3
if cfg.notify then
  waluna.log.info({ goal = goal })
end`,
		usage:
			"Use inside hooks to respect user choices without maintaining separate configuration state.",
		integration:
			"Values come from the in-memory schema plus settings.json in plugin-storage/<plugin_id>/. If the schema has not been registered yet, the returned table may be empty.",
	}),
	lua({
		slug: "waluna-ui-set-native-cursors",
		kind: "function",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.set_native_cursors",
		title: "Apply native cursors",
		signature: "waluna.ui.set_native_cursors(options: NativeCursorsOptions): NativeCursorsProfile",
		permission: "ui:cursor",
		summary: "Replaces native desktop cursors on Windows.",
		behavior:
			"Accepts size (default 32, clamped between 16 and 96) and a cursors or roles map from role name to a relative path inside the plugin folder. Role keys are lowercased. Only .cur, .ani, and .ico extensions are allowed, the file must exist, and paths escaping the plugin folder are rejected. Registers the profile and returns { pluginId, size, roles }.",
		params: [
			p("size", "integer", "Cursor size between 16 and 96. Default: 32."),
			p("cursors", "table", "Map of role -> relative path to a .cur, .ani, or .ico file."),
			p("roles", "table", "Alias for cursors accepted by the runtime."),
		],
		returns: [
			r("string", "Plugin ID.", "pluginId"),
			r("integer", "Applied cursor size.", "size"),
			r("table", "Final map of roles to file paths.", "roles"),
		],
		example: `waluna.ui.set_native_cursors({
  size = 32,
  cursors = {
    default = "pack/normal.cur",
    pointer = "pack/link.ani"
  }
})`,
		usage:
			"Use in visual theme plugins on Windows desktop. Cursor files must be packaged inside the plugin folder.",
		integration:
			"The profile is applied by the native desktop layer and cleared with waluna.ui.clear_native_cursors. On Android and builds without native support, the call does not alter the system browser.",
	}),
	lua({
		slug: "waluna-ui-clear-native-cursors",
		kind: "function",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.clear_native_cursors",
		title: "Restore native cursors",
		signature: "waluna.ui.clear_native_cursors(): boolean",
		permission: "ui:cursor",
		summary: "Removes the plugin's native cursor profile.",
		behavior:
			"Deletes the profile registered for the plugin in the cursor service and returns true if there was one to remove. The desktop then reverts to the default system cursors.",
		params: [],
		returns: [r("boolean", "true when a profile existed and was removed.", "return")],
		example: `local removed = waluna.ui.clear_native_cursors()
waluna.log.info({ cursors_removed = removed })`,
		usage:
			"Call in on_plugin_disabled and when the user turns off the cursor theme in settings.",
		integration:
			"Complements set_native_cursors and keeps the desktop clean when reloading or uninstalling the plugin.",
	}),
	lua({
		slug: "waluna-player-get-state",
		kind: "function",
		module: "waluna.player",
		category: "Player & Context",
		name: "waluna.player.get_state",
		title: "Read player state",
		signature: "waluna.player.get_state(): PlayerState",
		permission: "player:read",
		summary: "Returns the current player snapshot including media and playback state.",
		behavior:
			"Prefers the latest snapshot pushed by the player state provider and falls back to the hook context. Returns available, snapshot, player, anime, episode, and stream. player and snapshot carry the currently available playback state.",
		params: [],
		returns: [
			r("boolean", "Indicates whether player state is available.", "available"),
			r("any", "Raw provider snapshot, when present.", "snapshot"),
			r("object | nil", "Current playback state.", "player"),
			r("object | nil", "Currently playing anime.", "anime"),
			r("object | nil", "Current episode.", "episode"),
			r("object | nil", "Current stream.", "stream"),
		],
		example: `local state = waluna.player.get_state()
if state.available then
  waluna.log.info({ anime = state.anime and state.anime.title })
end`,
		usage:
			"Use in player hooks when the plugin needs to know what is playing without relying on a hook-specific payload.",
		integration:
			"Data comes from the player_state provider fed by context sent to POST /plugins/context/update and by playback hooks.",
	}),
	lua({
		slug: "waluna-player-get-tracks",
		kind: "function",
		module: "waluna.player",
		category: "Player & Context",
		name: "waluna.player.get_tracks",
		title: "Read available tracks",
		signature: "waluna.player.get_tracks(): { subtitles, audio, qualities }",
		permission: "player:read",
		summary: "Lists available subtitles, audio tracks, and qualities from the player.",
		behavior:
			"Reads the available tracks from the current player state and returns normalized lists under subtitles, audio, and qualities. Missing lists return empty.",
		params: [],
		returns: [
			r("array", "Available subtitle tracks.", "subtitles"),
			r("array", "Available audio tracks.", "audio"),
			r("array", "Available stream qualities.", "qualities"),
		],
		example: `local tracks = waluna.player.get_tracks()
waluna.log.info({ subtitles = #tracks.subtitles, audio = #tracks.audio })`,
		usage:
			"Use in player buttons or track-change hooks to build pickers or apply a user preference.",
		integration:
			"Track state arrives through the same player context channel. Changing tracks requires player:control with set_subtitle_track or set_audio_track.",
	}),
	lua({
		slug: "waluna-player-play",
		kind: "function",
		module: "waluna.player",
		category: "Player & Context",
		name: "waluna.player.play",
		title: "Start playback",
		signature: "waluna.player.play(): nil",
		permission: "player:control",
		summary: "Sends the playback.play command to the player.",
		behavior:
			"Pushes a fire-and-forget command to the player_state provider with name playback.play and a null payload. The command reaches the UI/player asynchronously and the function does not wait for confirmation.",
		params: [],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.player.play()`,
		usage:
			"Use in automations or buttons that need to resume playback after a user event.",
		integration:
			"Consumed by desktop or Android via player state. Pair with player.get_state to toggle between play and pause.",
	}),
	lua({
		slug: "waluna-player-pause",
		kind: "function",
		module: "waluna.player",
		category: "Player & Context",
		name: "waluna.player.pause",
		title: "Pause playback",
		signature: "waluna.player.pause(): nil",
		permission: "player:control",
		summary: "Sends the playback.pause command to the player.",
		behavior:
			"Pushes playback.pause with a null payload to the player state provider. Returns nil immediately.",
		params: [],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.player.pause()`,
		usage:
			"Use to pause when the plugin detects focus loss, end of session, or a custom pause rule.",
		integration:
			"The player responds asynchronously and fires pause hooks back to PluginManager, such as on_player_pause.",
	}),
	lua({
		slug: "waluna-player-next-episode",
		kind: "function",
		module: "waluna.player",
		category: "Player & Context",
		name: "waluna.player.next_episode",
		title: "Go to next episode",
		signature: "waluna.player.next_episode(): nil",
		permission: "player:control",
		summary: "Sends the playback.next_episode command to the player.",
		behavior:
			"Pushes playback.next_episode with a null payload to the player state provider. Returns nil without waiting for the switch.",
		params: [],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.player.next_episode()`,
		usage:
			"Use in player buttons or when an episode ends and the plugin wants to advance the sequence.",
		integration:
			"Actual navigation depends on the app's current episode list and triggers the standard episode-change events.",
	}),
	lua({
		slug: "waluna-player-previous-episode",
		kind: "function",
		module: "waluna.player",
		category: "Player & Context",
		name: "waluna.player.previous_episode",
		title: "Go to previous episode",
		signature: "waluna.player.previous_episode(): nil",
		permission: "player:control",
		summary: "Sends the playback.previous_episode command to the player.",
		behavior:
			"Pushes playback.previous_episode with a null payload to the player state provider. Returns nil without waiting for a response.",
		params: [],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.player.previous_episode()`,
		usage:
			"Use in custom shortcuts or buttons for navigating between episodes.",
		integration:
			"Delivered to the player over the same channel as other playback.* commands and respects the current episode bounds.",
	}),
	lua({
		slug: "waluna-player-seek",
		kind: "function",
		module: "waluna.player",
		category: "Player & Context",
		name: "waluna.player.seek",
		title: "Seek video position",
		signature: "waluna.player.seek(seconds: number): nil",
		permission: "player:control",
		summary: "Sends the playback.seek command with the target timestamp.",
		behavior:
			"Pushes playback.seek with payload { seconds } to the player state provider. The number may be fractional for sub-second precision.",
		params: [p("seconds", "number", "Target position in seconds.", true)],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.player.seek(120.5)`,
		usage:
			"Use to skip openings, rewind a few seconds, or jump to a bookmark saved by the plugin.",
		integration:
			"The actual seek happens in the native player, via libmpv on desktop or libmpv/libVLC on Android, and updates timing state through player events.",
	}),
	lua({
		slug: "waluna-player-set-volume",
		kind: "function",
		module: "waluna.player",
		category: "Player & Context",
		name: "waluna.player.set_volume",
		title: "Set volume",
		signature: "waluna.player.set_volume(volume: number): nil",
		permission: "player:control",
		summary: "Sends the playback.set_volume command to the player.",
		behavior:
			"Pushes playback.set_volume with payload { volume } to the player state provider. The value is forwarded to the native player.",
		params: [p("volume", "number", "Target volume, typically between 0 and 1.", true)],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.player.set_volume(0.8)`,
		usage:
			"Use in audio profiles, volume shortcuts, or restoring user preferences.",
		integration:
			"Out-of-range values may be clamped by the player. The final value appears in the state snapshot once the player publishes confirmation.",
	}),
	lua({
		slug: "waluna-player-set-speed",
		kind: "function",
		module: "waluna.player",
		category: "Player & Context",
		name: "waluna.player.set_speed",
		title: "Set playback speed",
		signature: "waluna.player.set_speed(speed: number): nil",
		permission: "player:control",
		summary: "Sends the playback.set_speed command to the player.",
		behavior:
			"Pushes playback.set_speed with payload { speed } to the player state provider. Speed is applied asynchronously by the player.",
		params: [p("speed", "number", "Speed multiplier, such as 1.0 or 1.5.", true)],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.player.set_speed(1.5)`,
		usage:
			"Use in study plugins, speed shortcuts, or restoring per-profile preferences.",
		integration:
			"The actual change triggers the on_player_speed_changed hook and updates playback state in subsequent snapshots.",
	}),
	lua({
		slug: "waluna-player-set-subtitle-track",
		kind: "function",
		module: "waluna.player",
		category: "Player & Context",
		name: "waluna.player.set_subtitle_track",
		title: "Select subtitle track",
		signature: "waluna.player.set_subtitle_track(track: any): nil",
		permission: "player:control",
		summary: "Sends the playback.set_subtitle_track command to the player.",
		behavior:
			"Converts track to JSON and pushes playback.set_subtitle_track with payload { track }. The value can be a numeric index, a string ID, or an object accepted by the player.",
		params: [p("track", "number | string | object", "Identifier of the chosen subtitle track.", true)],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.player.set_subtitle_track(1)
waluna.player.set_subtitle_track("en-US")`,
		usage:
			"Use in custom subtitle pickers or to apply the profile's preferred subtitle language.",
		integration:
			"Candidates can be read from player.get_tracks under subtitles. Confirmation arrives via the on_player_track_changed hook.",
	}),
	lua({
		slug: "waluna-player-set-audio-track",
		kind: "function",
		module: "waluna.player",
		category: "Player & Context",
		name: "waluna.player.set_audio_track",
		title: "Select audio track",
		signature: "waluna.player.set_audio_track(track: any): nil",
		permission: "player:control",
		summary: "Sends the playback.set_audio_track command to the player.",
		behavior:
			"Converts track to JSON and pushes playback.set_audio_track with payload { track }. Accepts an index, ID, or object understood by the player.",
		params: [p("track", "number | string | object", "Identifier of the chosen audio track.", true)],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.player.set_audio_track(2)
waluna.player.set_audio_track({ id = "jpn", label = "Japanese" })`,
		usage:
			"Use to switch between original and dubbed audio in plugin actions or language preferences.",
		integration:
			"Available tracks come from player.get_tracks under audio. The switch is reflected in player state and the track-change event.",
	}),
	lua({
		slug: "waluna-anime-get-current",
		kind: "function",
		module: "waluna.anime",
		category: "Player & Context",
		name: "waluna.anime.get_current",
		title: "Current anime",
		signature: "waluna.anime.get_current(): table | nil",
		permission: "anime:read",
		summary: "Returns the anime currently playing in the player.",
		behavior:
			"Reads the anime from the latest player provider snapshot. When no snapshot is available, falls back to the anime field in the hook context. Returns nil if no anime is active.",
		params: [],
		returns: [r("table | nil", "Current anime object.", "return")],
		example: `local anime = waluna.anime.get_current()
if anime then
  waluna.log.info({ title = anime.title or anime.titles and anime.titles[1] })
end`,
		usage:
			"Use in general app hooks to find the current anime without depending on specific payload fields.",
		integration:
			"Data comes from the playback context sent by the app. The object may include id, title, cover, and extra metadata depending on the provider.",
	}),
	lua({
		slug: "waluna-episode-get-current",
		kind: "function",
		module: "waluna.episode",
		category: "Player & Context",
		name: "waluna.episode.get_current",
		title: "Current episode",
		signature: "waluna.episode.get_current(): table | nil",
		permission: "episode:read",
		summary: "Returns the episode currently playing in the player.",
		behavior:
			"Prefers the episode from the player provider snapshot and falls back to the hook context when needed. Returns nil when the player is not on an episode.",
		params: [],
		returns: [r("table | nil", "Current episode object.", "return")],
		example: `local ep = waluna.episode.get_current()
if ep then
  waluna.log.info({ number = ep.number, title = ep.title })
end`,
		usage:
			"Use to count episodes, build deduplication keys, or update plugin state during player events.",
		integration:
			"Pairs with waluna.anime.get_current to identify the anime-episode pair. number may arrive as a number and title may be nil.",
	}),
	lua({
		slug: "waluna-stream-get-current",
		kind: "function",
		module: "waluna.stream",
		category: "Player & Context",
		name: "waluna.stream.get_current",
		title: "Current stream",
		signature: "waluna.stream.get_current(): table | nil",
		permission: "stream:read",
		summary: "Returns the stream selected for the current episode.",
		behavior:
			"Reads the stream from the latest snapshot and falls back to the hook context. Returns nil when no stream is active.",
		params: [],
		returns: [r("table | nil", "Current stream object.", "return")],
		example: `local stream = waluna.stream.get_current()
if stream then
  waluna.log.debug({ quality = stream.quality, kind = stream.streamType })
end`,
		usage:
			"Use in diagnostic or UI plugins to show the active stream's quality, URL, and type.",
		integration:
			"Fields follow the normalized stream format and may include quality, resolution, streamType, and url. The media proxy may rewrite the final URL before playback.",
	}),
	lua({
		slug: "waluna-page-get-current",
		kind: "function",
		module: "waluna.page",
		category: "Player & Context",
		name: "waluna.page.get_current",
		title: "Current page",
		signature: "waluna.page.get_current(): any",
		permission: "page:read",
		summary: "Returns the current page or route of the app.",
		behavior:
			"Reads the page field from the player state provider. When the provider does not exist or has not received context yet, returns null.",
		params: [],
		returns: [r("any", "Current page value, typically a route string or screen object.", "return")],
		example: `local page = waluna.page.get_current()
if page then
  waluna.log.info({ page = page.route or page.path or tostring(page) })
end`,
		usage:
			"Use to adapt plugin behavior to the open screen, such as showing a shortcut only in the library or the player.",
		integration:
			"Updated by the app and also delivered in the on_page_changed hook payload. The value may be a string or an object depending on the UI version.",
	}),
	lua({
		slug: "waluna-context-snapshot",
		kind: "function",
		module: "waluna.context",
		category: "Player & Context",
		name: "waluna.context.snapshot",
		title: "Full context snapshot",
		signature: "waluna.context.snapshot(): ContextSnapshot",
		permission: "context:read",
		summary: "Combines app, plugin, profile, player, and settings into a single object.",
		behavior:
			"Builds an object with app, plugin, profile, page, playback, player, anime, episode, stream, and settings. The plugin block carries id, name, version, permissions, and hooks. profile comes from the active profile, settings from the global service, and media fields from the player snapshot.",
		params: [],
		returns: [
			r("object", "App version and client flags.", "app"),
			r("object", "Plugin ID, name, version, permissions, and hooks.", "plugin"),
			r("object | nil", "Active user profile.", "profile"),
			r("any", "Current page.", "page"),
			r("object | nil", "Playback state.", "playback"),
			r("object | nil", "Same playback state under player.", "player"),
			r("object | nil", "Current anime.", "anime"),
			r("object | nil", "Current episode.", "episode"),
			r("object | nil", "Current stream.", "stream"),
			r("object", "Global Waluna settings.", "settings"),
		],
		example: `local ctx = waluna.context.snapshot()
waluna.log.info({
  app = ctx.app and ctx.app.version,
  profile = ctx.profile and ctx.profile.name,
  language = ctx.settings and ctx.settings.language
})`,
		usage:
			"Use when the plugin needs a consistent view of the environment before making decisions, such as building a session report or diagnostic modal.",
		integration:
			"This is the broadest call in the context API and requires context:read. For targeted data, prefer anime, episode, stream, page, or player.get_state.",
	}),
	lua({
		slug: "waluna-navigation-go",
		kind: "function",
		module: "waluna.navigation",
		category: "Navigation",
		name: "waluna.navigation.go",
		title: "Navigate to route",
		signature: "waluna.navigation.go(payload: any): nil",
		permission: "navigation:control",
		summary: "Pushes the navigation.go command to the UI.",
		behavior:
			"Converts payload to JSON and sends the navigation.go command to the player state provider. The UI interprets the route or target object. Returns nil immediately.",
		params: [p("payload", "string | table", "Route string or navigation object accepted by the UI.", true)],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.navigation.go("/library")
waluna.navigation.go({ route = "/library", tab = "watching" })`,
		usage:
			"Use in sidebar items, anime actions, or toast confirmations to take the user to a specific screen.",
		integration:
			"Consumed by the client router. Invalid routes are handled by the UI itself without crashing the plugin.",
	}),
	lua({
		slug: "waluna-navigation-open-external",
		kind: "function",
		module: "waluna.navigation",
		category: "Navigation",
		name: "waluna.navigation.open_external",
		title: "Open external link",
		signature: "waluna.navigation.open_external(payload: any): nil",
		permission: "navigation:control",
		summary: "Asks the app to open a URL outside the interface.",
		behavior:
			"Converts payload to JSON and pushes navigation.open_external. Typically payload is a URL string, though the function forwards any value accepted by the UI.",
		params: [p("payload", "string | table", "URL string or object containing the URL to open.", true)],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.navigation.open_external("https://github.com/kyl8/waluna")`,
		usage:
			"Use to open documentation pages, source login pages, or community links from plugin buttons.",
		integration:
			"The desktop or Android client opens the URL. Validate the URL scheme before forwarding data from user settings.",
	}),
	lua({
		slug: "waluna-navigation-open-anime",
		kind: "function",
		module: "waluna.navigation",
		category: "Navigation",
		name: "waluna.navigation.open_anime",
		title: "Open anime page",
		signature: "waluna.navigation.open_anime(anilistId: integer | number | string): nil",
		permission: "navigation:control",
		summary: "Opens an anime by its AniList ID.",
		behavior:
			"Accepts an integer, fractional number, or string, converts it to text, and pushes navigation.open_anime with payload { id }. Any other type throws an error requesting an AniList ID. Returns nil.",
		params: [p("anilistId", "integer | number | string", "AniList ID of the anime.", true)],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.navigation.open_anime(154587)
waluna.navigation.open_anime("154587")`,
		usage:
			"Use in recommendations, history, or library actions that take the user to an anime's details page.",
		integration:
			"The ID is passed to the app router. If the anime is not cached, the details page fetches metadata through core services.",
	}),
	lua({
		slug: "waluna-navigation-open-watch",
		kind: "function",
		module: "waluna.navigation",
		category: "Navigation",
		name: "waluna.navigation.open_watch",
		title: "Open watch screen",
		signature: "waluna.navigation.open_watch(payload: any): nil",
		permission: "navigation:control",
		summary: "Requests the app to open an anime or episode for playback.",
		behavior:
			"Converts payload to JSON and pushes navigation.open_watch. The payload can carry animeId, episode, and other fields expected by the playback flow. Returns nil.",
		params: [p("payload", "table", "Anime and episode data to play.", true)],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.navigation.open_watch({
  animeId = 154587,
  episode = 1,
  title = "Sousou no Frieren"
})`,
		usage:
			"Use in continue-watching shortcuts or actions that start an episode directly.",
		integration:
			"The watch flow works with source selection and the media proxy. animeId and episode must exist in the catalog or current context.",
	}),
	lua({
		slug: "waluna-assets-url",
		kind: "function",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.url",
		title: "Generate asset URL",
		signature: "waluna.assets.url(path: string): string",
		permission: "assets:read",
		summary: "Returns the public URL of a file inside the plugin's assets folder.",
		behavior:
			"Validates path as a safe relative path under assets/ and builds the URL /plugins/<plugin_id>/assets/<path>. Rejects absolute paths and directory traversal attempts.",
		params: [p("path", "string", "Relative path inside the plugin's assets/ folder.", true)],
		returns: [r("string", "Public asset URL in the format /plugins/<id>/assets/<path>.", "return")],
		example: `local url = waluna.assets.url("avatars/akira.png")
waluna.ui.emit("session-tracker:avatar", { url = url })`,
		usage:
			"Use to reference icons, covers, and audio files used by slots, modals, or avatar manifests.",
		integration:
			"The file must exist in <plugin_dir>/assets/. The core server serves /plugins/:id/assets/* from that directory.",
	}),
	lua({
		slug: "waluna-assets-list",
		kind: "function",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.list",
		title: "List asset files",
		signature: "waluna.assets.list(path?: string): AssetEntry[]",
		permission: "assets:read",
		summary: "Lists the contents of assets/ or a subfolder.",
		behavior:
			"Resolves the relative prefix inside assets/ and reads the directory. Returns a list with name, path relative to assets/, and isDirectory. Missing or empty folders return an empty list.",
		params: [p("path", "string", "Relative subfolder inside assets/. Optional.")],
		returns: [
			r("string", "File or folder name.", "name"),
			r("string", "Path relative to assets/.", "path"),
			r("boolean", "Indicates whether the entry is a directory.", "isDirectory"),
		],
		example: `local items = waluna.assets.list("packs")
for _, item in ipairs(items) do
  waluna.log.debug({ name = item.name, directory = item.isDirectory })
end`,
		usage:
			"Use to discover packaged packs, themes, or image files without hardcoding filenames in Lua.",
		integration:
			"Equivalent to inspecting <plugin_dir>/assets/<path>. Does not list files outside assets/; for the rest of the plugin folder use list_files.",
	}),
	lua({
		slug: "waluna-assets-read-json",
		kind: "function",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.read_json",
		title: "Read JSON from assets",
		signature: "waluna.assets.read_json(path: string): any",
		permission: "assets:read",
		summary: "Reads and parses a JSON file inside assets/.",
		behavior:
			"Validates the relative path inside assets/, reads the file as text, and converts the JSON into Lua values. Missing files or invalid JSON throw an error.",
		params: [p("path", "string", "Relative path of the JSON file inside assets/.", true)],
		returns: [r("any", "JSON content converted to Lua.", "return")],
		example: `local manifest = waluna.assets.read_json("avatars.json")
local total = #manifest.groups`,
		usage:
			"Use to load catalogs, theme data, or avatar manifests packaged with the plugin.",
		integration:
			"Reading is confined to <plugin_dir>/assets/. The file must be valid JSON; for other plugin directories use waluna.assets.read_json_file.",
	}),
	lua({
		slug: "waluna-assets-exists",
		kind: "function",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.exists",
		title: "Check file existence",
		signature: "waluna.assets.exists(path: string): boolean",
		permission: "assets:read",
		summary: "Checks whether a path exists inside the plugin folder.",
		behavior:
			"Validates path as a safe relative path within the plugin folder and returns true if the file or directory exists. Paths escaping the plugin folder are rejected.",
		params: [p("path", "string", "Relative path from the plugin root folder.", true)],
		returns: [r("boolean", "true when the path exists.", "return")],
		example: `if waluna.assets.exists("assets/pack/cursor.cur") then
  waluna.log.info({ cursor = "available" })
end`,
		usage:
			"Use before applying optional styles, cursors, or icons to avoid errors in partial installations.",
		integration:
			"Like list_files and read_file, operates from the plugin root, including assets/, but never outside it.",
	}),
	lua({
		slug: "waluna-assets-list-files",
		kind: "function",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.list_files",
		title: "List plugin files",
		signature: "waluna.assets.list_files(path?: string): AssetEntry[]",
		permission: "assets:read",
		summary: "Lists files and folders starting from the plugin root.",
		behavior:
			"Resolves the relative path from the plugin folder and reads the directory. Returns entries with name, path relative to the root, and isDirectory. Absolute paths and traversal attempts are rejected.",
		params: [p("path", "string", "Subfolder relative to the plugin root. Optional.")],
		returns: [
			r("string", "Entry name.", "name"),
			r("string", "Path relative to the plugin root.", "path"),
			r("boolean", "Indicates whether it is a directory.", "isDirectory"),
		],
		example: `local files = waluna.assets.list_files("assets/pack")
for _, file in ipairs(files) do
  waluna.log.debug({ path = file.path })
end`,
		usage:
			"Use to scan the plugin's assets or data folders when you do not want to rely solely on fixed filenames.",
		integration:
			"The allowed root is the plugin directory at plugins/<plugin_id>/. Listing includes plugin.json and scripts, though writing to those files is blocked.",
	}),
	lua({
		slug: "waluna-assets-read-file",
		kind: "function",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.read_file",
		title: "Read plugin text file",
		signature: "waluna.assets.read_file(path: string): string",
		permission: "assets:read",
		summary: "Reads a text file inside the plugin folder.",
		behavior:
			"Validates the path relative to the plugin root, reads the file as a UTF-8 string, and returns its content. Paths outside the plugin folder are rejected.",
		params: [p("path", "string", "Relative path of a file in the plugin folder.", true)],
		returns: [r("string", "File contents as text.", "return")],
		example: `local inf = waluna.assets.read_file("assets/pack/Install.inf")
waluna.log.debug({ length = #inf })`,
		usage:
			"Use to read cursor manifests, CSS files, or data lists packaged with the plugin.",
		integration:
			"Reads from <plugin_dir>/<path>. For parsed JSON use read_json_file; for raw bytes use read_bytes.",
	}),
	lua({
		slug: "waluna-assets-read-bytes",
		kind: "function",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.read_bytes",
		title: "Read plugin file bytes",
		signature: "waluna.assets.read_bytes(path: string): string",
		permission: "assets:read",
		summary: "Reads the binary content of a plugin file.",
		behavior:
			"Validates the path relative to the plugin root and returns the raw bytes as a Lua string. Works for .cur files, images, and binary data.",
		params: [p("path", "string", "Relative path of the binary file.", true)],
		returns: [r("string", "Raw binary content of the file.", "return")],
		example: `local bytes = waluna.assets.read_bytes("assets/pack/normal.cur")
waluna.log.debug({ size = #bytes })`,
		usage:
			"Use to compute hashes, copy files between plugin folders, or inspect binary headers.",
		integration:
			"To write bytes back, use waluna.assets.write_bytes. Access is confined to <plugin_dir>/<path>.",
	}),
	lua({
		slug: "waluna-assets-read-json-file",
		kind: "function",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.read_json_file",
		title: "Read JSON from plugin folder",
		signature: "waluna.assets.read_json_file(path: string): any",
		permission: "assets:read",
		summary: "Reads and parses a JSON file in any subfolder of the plugin.",
		behavior:
			"Validates the path relative to the plugin root, reads the file, and converts JSON to Lua values. Unlike read_json, it is not restricted to the assets/ folder.",
		params: [p("path", "string", "Relative path of a JSON file in the plugin folder.", true)],
		returns: [r("any", "JSON content converted to Lua.", "return")],
		example: `local data = waluna.assets.read_json_file("packs/inf.json")
waluna.log.info({ total = #data })`,
		usage:
			"Use for plugin data files outside assets/ or to read back files written with write_json.",
		integration:
			"Operates on <plugin_dir>/<path> and blocks .. traversal or absolute paths. Invalid JSON throws an error in the hook.",
	}),
	lua({
		slug: "waluna-assets-write",
		kind: "function",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.write",
		title: "Write text file",
		signature: "waluna.assets.write(path: string, content: string): nil",
		permission: "assets:write",
		summary: "Writes a text file inside the plugin folder.",
		behavior:
			"Validates the write path relative to the plugin root, creates parent directories, and writes content as UTF-8. Writing to plugin.json, the plugin entry file, .lua and .luau files, hidden components, and dot segments is forbidden. Absolute paths and traversal attempts are rejected.",
		params: [
			p("path", "string", "Relative path of the file to write.", true),
			p("content", "string", "Text content.", true),
		],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.assets.write("cache/report.txt", "session updated")`,
		usage:
			"Use for text caches, temporary files, or small reports. For structured data prefer write_json, and for binary data use write_bytes or write_base64.",
		integration:
			"Files are stored inside plugins/<plugin_id>/ and served if placed under assets/. Never overwrites the manifest or plugin Lua scripts.",
	}),
	lua({
		slug: "waluna-assets-write-base64",
		kind: "function",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.write_base64",
		title: "Write file from base64",
		signature: "waluna.assets.write_base64(path: string, content: string): nil",
		permission: "assets:write",
		summary: "Decodes base64 and writes the resulting bytes to the plugin folder.",
		behavior:
			"Validates the path with the same rules as write, decodes content as standard base64, creates parent directories, and writes the bytes. Invalid base64 throws an error.",
		params: [
			p("path", "string", "Relative path of the destination file.", true),
			p("content", "string", "Base64-encoded content.", true),
		],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.assets.write_base64("cache/avatar.png", "iVBORw0KGgo=")`,
		usage:
			"Use to save images and binaries fetched over HTTP or embedded in plugin settings.",
		integration:
			"Automatically creates intermediate folders inside plugins/<plugin_id>/. The same protected extensions and files as write are blocked.",
	}),
	lua({
		slug: "waluna-assets-write-bytes",
		kind: "function",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.write_bytes",
		title: "Write raw bytes",
		signature: "waluna.assets.write_bytes(path: string, content: string): nil",
		permission: "assets:write",
		summary: "Writes a Lua string as raw bytes inside the plugin folder.",
		behavior:
			"Validates the write path, creates parent directories, and writes the string bytes without text conversion. Accepts content from read_bytes or constructed by the script.",
		params: [
			p("path", "string", "Relative path of the destination file.", true),
			p("content", "string", "Raw bytes in a Lua string.", true),
		],
		returns: [r("nil", "No return value.", "return")],
		example: `local bytes = waluna.assets.read_bytes("assets/source.bin")
waluna.assets.write_bytes("cache/copy.bin", bytes)`,
		usage:
			"Use to copy binary files, build caches, or persist binary responses downloaded via waluna.http.download.",
		integration:
			"Follows the same restrictions as write: no plugin.json, entry point, or Lua scripts, and only relative paths inside the plugin.",
	}),
	lua({
		slug: "waluna-assets-write-json",
		kind: "function",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.write_json",
		title: "Write JSON to plugin folder",
		signature: "waluna.assets.write_json(path: string, value: any): nil",
		permission: "assets:write",
		summary: "Serializes a Lua value to JSON and writes it in the plugin folder.",
		behavior:
			"Converts value to JSON, validates the write path, creates parent directories, and writes pretty-printed JSON. Blocks the same protected files as write.",
		params: [
			p("path", "string", "Relative path of the JSON file.", true),
			p("value", "any", "JSON-serializable Lua value.", true),
		],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.assets.write_json("cache/session.json", {
  count = 2,
  lastKey = "154587:1"
})`,
		usage:
			"Use for structured caches or plugin data files that do not belong in private storage.",
		integration:
			"The JSON is stored at plugins/<plugin_id>/<path> and can be read with waluna.assets.read_json_file. Private storage remains the recommended choice for simple state.",
	}),
	lua({
		slug: "waluna-schedule-every",
		kind: "function",
		module: "waluna.schedule",
		category: "Scheduling",
		name: "waluna.schedule.every",
		title: "Schedule recurring hook",
		signature: "waluna.schedule.every(options: ScheduleOptions): PluginScheduleStatus",
		permission: "schedule:write",
		summary: "Registers a periodic task that invokes a plugin hook.",
		behavior:
			"Requires an identifier id up to 80 characters and hook up to 120 characters using A-Z, a-z, 0-9, hyphen, underscore, and dot. The interval can be passed via every, intervalSeconds, every_seconds, seconds, or as a text string with units s, sec, secs, second, seconds, m, min, mins, minute, minutes, h, hr, hrs, hour, hours, d, day, days, w, week, weeks, mo, month, months, mes, or meses. Minimum is 60 seconds and maximum is 366 days (31622400 seconds). runOnRegister is a boolean defaulting to false. Returns the normalized status and persists it to __schedules.json in plugin storage.",
		params: [
			p("id", "string", "Schedule identifier up to 80 characters.", true),
			p("hook", "string", "Name of the plugin hook called on each run.", true),
			p("every | intervalSeconds | every_seconds | seconds", "string | integer", "Interval between 60s and 366d. Strings accept units such as 30m, 2h, 1d, and 1mo."),
			p("runOnRegister", "boolean", "Runs the hook immediately upon registration. Default: false."),
		],
		returns: [
			r("string", "Schedule ID.", "id"),
			r("string", "Hook invoked.", "hook"),
			r("integer", "Interval in seconds.", "intervalSeconds"),
			r("boolean", "Whether it runs on registration.", "runOnRegister"),
			r("integer", "Creation timestamp.", "registeredAt"),
			r("integer", "Last update timestamp.", "updatedAt"),
			r("integer | nil", "Next scheduled execution.", "nextRunAt"),
			r("integer | nil", "Last execution.", "lastRunAt"),
			r("integer | nil", "Last successful execution.", "lastSuccessAt"),
			r("integer | nil", "Last failed execution.", "lastErrorAt"),
			r("string | nil", "Message from the last error.", "lastError"),
			r("integer", "Total execution count.", "runCount"),
			r("integer", "Successful execution count.", "successCount"),
			r("integer", "Failed execution count.", "failureCount"),
			r("boolean", "Indicates whether an execution is currently running.", "running"),
		],
		example: `waluna.schedule.every({
  id = "sync",
  hook = "on_sync_tick",
  every = "30m",
  runOnRegister = false
})`,
		usage:
			"Use for periodic syncs, plugin cache cleanup, or external data refreshes that should not run on every app event.",
		integration:
			"The PluginManager scheduler invokes the hook even while the app is idle and persists state in plugin-storage/<plugin_id>/__schedules.json. Clear it in on_plugin_disabled with schedule.clear.",
	}),
	lua({
		slug: "waluna-schedule-register",
		kind: "alias",
		module: "waluna.schedule",
		category: "Scheduling",
		name: "waluna.schedule.register",
		title: "Alias for schedule.every",
		signature: "waluna.schedule.register(options: ScheduleOptions): PluginScheduleStatus",
		permission: "schedule:write",
		summary: "Alias with the exact same behavior as waluna.schedule.every.",
		behavior:
			"Points to the same Lua function registered under every. Accepts the same id, hook, interval, and runOnRegister fields and returns the same status persisted in __schedules.json.",
		params: [
			p("id", "string", "Schedule identifier up to 80 characters.", true),
			p("hook", "string", "Name of the hook called on execution.", true),
			p("every | intervalSeconds | every_seconds | seconds", "string | integer", "Interval between 60s and 366d.", true),
			p("runOnRegister", "boolean", "Runs immediately on registration. Default: false."),
		],
		returns: [
			r("object", "Same PluginScheduleStatus returned by every.", "status"),
		],
		example: `waluna.schedule.register({
  id = "cleanup",
  hook = "on_cleanup_tick",
  every = "1d"
})`,
		usage:
			"Use if your plugin code prefers register as the standard name. Both names coexist without creating duplicate schedules as long as the id matches.",
		integration:
			"Literally the same runtime function as every. Shared state lives in plugin-storage/<plugin_id>/__schedules.json.",
		aliases: ["waluna.schedule.every"],
	}),
	lua({
		slug: "waluna-schedule-status",
		kind: "function",
		module: "waluna.schedule",
		category: "Scheduling",
		name: "waluna.schedule.status",
		title: "Query schedule status",
		signature: "waluna.schedule.status(id?: string): PluginScheduleStatus | PluginScheduleStatus[] | nil",
		permission: "schedule:read",
		summary: "Returns the status of a single schedule or all schedules for the plugin.",
		behavior:
			"With an id, returns the matching status or nil if it does not exist. Without an id, returns an array of all plugin schedules sorted by id.",
		params: [p("id", "string", "ID of a specific schedule. Optional.")],
		returns: [
			r("object | array | nil", "Single status object, array of statuses, or nil.", "return"),
		],
		example: `local status = waluna.schedule.status("sync")
local all = waluna.schedule.status()
waluna.log.info({ total = #all, running = status and status.running })`,
		usage:
			"Use in diagnostic modals or before recreating a schedule to inspect run counters and the last error.",
		integration:
			"Data comes from the in-memory scheduler and mirrors what is persisted in __schedules.json inside plugin storage.",
	}),
	lua({
		slug: "waluna-schedule-clear",
		kind: "function",
		module: "waluna.schedule",
		category: "Scheduling",
		name: "waluna.schedule.clear",
		title: "Remove schedule",
		signature: "waluna.schedule.clear(id: string): boolean",
		permission: "schedule:write",
		summary: "Removes a schedule registered by the plugin.",
		behavior:
			"Deletes the schedule by ID for the current plugin and returns true if it existed. Removal also updates __schedules.json.",
		params: [p("id", "string", "ID of the schedule to remove.", true)],
		returns: [r("boolean", "true when the schedule was found and removed.", "return")],
		example: `waluna.schedule.clear("sync")`,
		usage:
			"Call in on_plugin_disabled and when the user disables a periodic sync in plugin settings.",
		integration:
			"Prevents further runs of the scheduled hook. Any run already in progress finishes normally before the schedule disappears.",
	}),
	lua({
		slug: "waluna-http-request",
		kind: "function",
		module: "waluna.http",
		category: "Integrations",
		name: "waluna.http.request",
		title: "HTTP request",
		signature: "waluna.http.request(options: HttpRequestOptions): HttpResponse",
		permission: "http:request",
		summary: "Performs an HTTP request using the core Rust HTTP client.",
		behavior:
			"url is required and must start with http:// or https://. method is optional, defaults to GET, and is uppercased. headers accepts a string map. A string body is sent as-is; any other JSON value is serialized with content-type application/json. timeoutMs or timeout_ms defaults to 15000 and is clamped between 500 and 30000 ms. Responses are capped at 16 MiB and return ok (true for 2xx status), status, headers, body as lossy UTF-8, and parsed json or nil.",
		params: [
			p("url", "string", "Target http or https URL.", true),
			p("method", "string", "HTTP method. Default: GET."),
			p("headers", "table<string, string>", "Request headers."),
			p("body", "string | table | any", "Body as plain text or JSON value."),
			p("timeoutMs | timeout_ms", "integer", "Timeout between 500 and 30000 ms. Default: 15000."),
		],
		returns: [
			r("boolean", "true when status is between 200 and 299.", "ok"),
			r("integer", "Numeric HTTP status code.", "status"),
			r("table", "Response headers.", "headers"),
			r("string", "Response body as lossy UTF-8 text.", "body"),
			r("any | nil", "Parsed JSON body, or nil when not valid JSON.", "json"),
		],
		example: `local res = waluna.http.request({
  url = "https://api.example.invalid/status",
  method = "GET",
  headers = { ["user-agent"] = "WalunaPlugin/1.0" },
  timeoutMs = 15000
})
if res.ok then
  waluna.log.info({ response = res.json })
end`,
		usage:
			"Use to integrate external metadata, notification, or sync APIs without exposing the filesystem to Lua.",
		integration:
			"Requests originate from the Rust process and bypass the media proxy. The 16 MiB cap protects the Lua VM memory, which defaults to 4 MiB. Keep credentials out of source code.",
	}),
	lua({
		slug: "waluna-http-download",
		kind: "function",
		module: "waluna.http",
		category: "Integrations",
		name: "waluna.http.download",
		title: "Download binary file",
		signature: "waluna.http.download(options: HttpDownloadOptions): DownloadResponse",
		permission: "http:request",
		summary: "Downloads a file via GET and returns its bytes encoded in base64.",
		behavior:
			"Always uses GET. url must start with http:// or https://. headers is optional. timeoutMs or timeout_ms defaults to 30000 and is clamped between 500 and 120000 ms. The body is capped at 16 MiB and returns ok, status, headers, bytes (size in bytes), and bodyBase64 with the encoded content.",
		params: [
			p("url", "string", "File http or https URL.", true),
			p("headers", "table<string, string>", "Optional request headers."),
			p("timeoutMs | timeout_ms", "integer", "Timeout between 500 and 120000 ms. Default: 30000."),
		],
		returns: [
			r("boolean", "true for 2xx status codes.", "ok"),
			r("integer", "HTTP status code.", "status"),
			r("table", "Response headers.", "headers"),
			r("integer", "Body size in bytes.", "bytes"),
			r("string", "Binary content encoded in base64.", "bodyBase64"),
		],
		example: `local file = waluna.http.download({
  url = "https://example.invalid/icon.png",
  timeoutMs = 30000
})
if file.ok then
  waluna.assets.write_base64("cache/icon.png", file.bodyBase64)
end`,
		usage:
			"Use to download images, cursors, or data files that will be saved with waluna.assets.write_base64.",
		integration:
			"Pairs with write_base64 to persist inside the plugin and assets.url to serve the file. The higher maximum timeout compared to request accommodates slow downloads without stalling the VM.",
	}),
	lua({
		slug: "waluna-discord-set-activity",
		kind: "function",
		module: "waluna.discord",
		category: "Integrations",
		name: "waluna.discord.set_activity",
		title: "Set Discord Rich Presence",
		signature: "waluna.discord.set_activity(options: DiscordActivityInput): nil",
		permission: "discord:rpc",
		summary: "Publishes the current Waluna activity to Discord RPC.",
		behavior:
			"Fields follow camelCase: name, activityType, statusDisplayType, details, detailsUrl, state, stateUrl, largeImageKey, largeImageText, largeImageUrl, smallImageKey, smallImageText, smallImageUrl, startTimestamp and endTimestamp as 64-bit integers, partyId, partyCurrentSize, and partyMaxSize as 32-bit integers, joinSecret, spectateSecret, matchSecret, and buttons with { label, url } items. Connection requires WALUNA_DISCORD_APP_ID, connects lazily, and retries once if the first attempt fails. Service errors become Lua errors.",
		params: [
			p("details", "string", "Primary line displayed in Discord."),
			p("state", "string", "Secondary activity line."),
			p("activityType", "string", "Activity type accepted by RPC."),
			p("statusDisplayType", "string", "How the status is displayed."),
			p("detailsUrl | stateUrl", "string", "Links attached to the lines."),
			p("largeImageKey | smallImageKey", "string", "Image keys or URLs."),
			p("largeImageText | smallImageText", "string", "Tooltip text for the images."),
			p("startTimestamp | endTimestamp", "integer", "Timestamps in seconds."),
			p("partyId | partyCurrentSize | partyMaxSize", "string | integer", "Party metadata."),
			p("joinSecret | spectateSecret | matchSecret", "string", "Optional RPC secrets."),
			p("buttons", "array<{label, url}>", "Buttons displayed on the presence card."),
		],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.discord.set_activity({
  activityType = "watching",
  details = "Sousou no Frieren",
  state = "Episode 1",
  largeImageKey = "frieren",
  startTimestamp = waluna.time.now(),
  buttons = {
    { label = "Waluna", url = "https://github.com/kyl8/waluna" }
  }
})`,
		usage:
			"Use in on_stream_started to update the activity and in on_player_pause to reflect paused or idle state.",
		integration:
			"The bundled discord-rpc plugin at core/bundled/plugins/discord-rpc/ serves as the reference implementation. Clear the activity in on_plugin_disabled with clear_activity and handle connection errors without crashing the hook.",
	}),
	lua({
		slug: "waluna-discord-clear-activity",
		kind: "function",
		module: "waluna.discord",
		category: "Integrations",
		name: "waluna.discord.clear_activity",
		title: "Clear Rich Presence",
		signature: "waluna.discord.clear_activity(): nil",
		permission: "discord:rpc",
		summary: "Clears the current Discord RPC activity.",
		behavior:
			"Asks the service to clear the activity. When Discord is not configured or is already disconnected, the call succeeds without error. Returns nil.",
		params: [],
		returns: [r("nil", "No return value.", "return")],
		example: `waluna.discord.clear_activity()`,
		usage:
			"Call in on_plugin_disabled, on playback pause if the plugin hides activity when paused, or when the user disables RPC.",
		integration:
			"Does not require reconnecting: if the RPC client is inactive, clearing is a no-op. The plugin must still declare discord:rpc in its manifest.",
	}),
];
