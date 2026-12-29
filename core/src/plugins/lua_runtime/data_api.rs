use super::*;

pub(super) fn install_library_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let library = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("library:read");
    let can_write = permissions.allows("library:write");

    let manager_for_snapshot = services.library.clone();
    let snapshot = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "library:read")?;
            let manager = manager_for_snapshot.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            let value = block_on_async(manager.snapshot()).map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    library
        .set("snapshot", snapshot.clone())
        .map_err(|err| err.to_string())?;
    library
        .set("list", snapshot)
        .map_err(|err| err.to_string())?;

    let manager_for_continue = services.library.clone();
    let continue_watching = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "library:read")?;
            let manager = manager_for_continue.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            let value =
                block_on_async(manager.continue_watching()).map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    library
        .set("continue_watching", continue_watching)
        .map_err(|err| err.to_string())?;

    for (name, getter) in [
        ("history", "history"),
        ("favorites", "favorites"),
        ("planned", "planned"),
    ] {
        let manager = services.library.clone();
        let getter_name = getter.to_string();
        let function = lua
            .create_function(move |lua, ()| {
                require_permission(can_read, "library:read")?;
                let manager = manager.as_ref().ok_or_else(|| {
                    mlua::Error::RuntimeError("library service unavailable".to_string())
                })?;
                let value = match getter_name.as_str() {
                    "history" => serde_json::to_value(
                        block_on_async(manager.history()).map_err(mlua::Error::RuntimeError)?,
                    ),
                    "favorites" => serde_json::to_value(
                        block_on_async(manager.favorites()).map_err(mlua::Error::RuntimeError)?,
                    ),
                    _ => serde_json::to_value(
                        block_on_async(manager.planned()).map_err(mlua::Error::RuntimeError)?,
                    ),
                }
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
                lua.to_value(&value)
            })
            .map_err(|err| err.to_string())?;
        library.set(name, function).map_err(|err| err.to_string())?;
    }

    let manager_for_get = services.library.clone();
    let get = lua
        .create_function(move |lua, anilist_id: i32| {
            require_permission(can_read, "library:read")?;
            let manager = manager_for_get.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            let value = block_on_async(manager.get_anime(anilist_id))
                .map_err(mlua::Error::RuntimeError)?
                .and_then(|anime| serde_json::to_value(anime).ok())
                .unwrap_or(Value::Null);
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    library.set("get", get).map_err(|err| err.to_string())?;

    let manager_for_upsert = services.library.clone();
    let upsert = lua
        .create_function(move |lua, payload: LuaValue| {
            require_permission(can_write, "library:write")?;
            let manager = manager_for_upsert.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            let raw = lua_value_to_json(lua, payload, "library anime")?;
            let req: UpsertLibraryAnimeRequest = serde_json::from_value(raw)
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            let anime = block_on_async(manager.upsert_anime(req))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            lua.to_value(&anime)
        })
        .map_err(|err| err.to_string())?;
    library
        .set("upsert", upsert)
        .map_err(|err| err.to_string())?;

    let manager_for_patch = services.library.clone();
    let patch = lua
        .create_function(move |lua, (anilist_id, payload): (i32, LuaValue)| {
            require_permission(can_write, "library:write")?;
            let manager = manager_for_patch.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            let raw = lua_value_to_json(lua, payload, "library patch")?;
            let req: PatchLibraryAnimeRequest = serde_json::from_value(raw)
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            let anime = block_on_async(manager.patch_anime(anilist_id, req))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?
                .ok_or_else(|| {
                    mlua::Error::RuntimeError("anime not found in library".to_string())
                })?;
            lua.to_value(&anime)
        })
        .map_err(|err| err.to_string())?;
    library.set("patch", patch).map_err(|err| err.to_string())?;

    let manager_for_status = services.library.clone();
    let set_status = lua
        .create_function(move |lua, (anilist_id, status): (i32, String)| {
            require_permission(can_write, "library:write")?;
            let manager = manager_for_status.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            let status = parse_library_status(&status).map_err(mlua::Error::RuntimeError)?;
            let req = PatchLibraryAnimeRequest {
                title: None,
                poster: None,
                banner: None,
                total_episodes: None,
                source_id: None,
                progress: None,
                status: Some(status),
                favorite: None,
            };
            let anime = block_on_async(manager.patch_anime(anilist_id, req))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?
                .ok_or_else(|| {
                    mlua::Error::RuntimeError("anime not found in library".to_string())
                })?;
            lua.to_value(&anime)
        })
        .map_err(|err| err.to_string())?;
    library
        .set("set_status", set_status)
        .map_err(|err| err.to_string())?;

    let manager_for_favorite = services.library.clone();
    let set_favorite = lua
        .create_function(move |lua, (anilist_id, favorite): (i32, bool)| {
            require_permission(can_write, "library:write")?;
            let manager = manager_for_favorite.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            let req = PatchLibraryAnimeRequest {
                title: None,
                poster: None,
                banner: None,
                total_episodes: None,
                source_id: None,
                progress: None,
                status: None,
                favorite: Some(favorite),
            };
            let anime = block_on_async(manager.patch_anime(anilist_id, req))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?
                .ok_or_else(|| {
                    mlua::Error::RuntimeError("anime not found in library".to_string())
                })?;
            lua.to_value(&anime)
        })
        .map_err(|err| err.to_string())?;
    library
        .set("set_favorite", set_favorite)
        .map_err(|err| err.to_string())?;

    let manager_for_toggle = services.library.clone();
    let toggle_favorite = lua
        .create_function(move |lua, anilist_id: i32| {
            require_permission(can_write, "library:write")?;
            let manager = manager_for_toggle.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            let current = block_on_async(manager.get_anime(anilist_id))
                .map_err(mlua::Error::RuntimeError)?
                .ok_or_else(|| {
                    mlua::Error::RuntimeError("anime not found in library".to_string())
                })?;
            let req = PatchLibraryAnimeRequest {
                title: None,
                poster: None,
                banner: None,
                total_episodes: None,
                source_id: None,
                progress: None,
                status: None,
                favorite: Some(!current.favorite),
            };
            let anime = block_on_async(manager.patch_anime(anilist_id, req))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?
                .ok_or_else(|| {
                    mlua::Error::RuntimeError("anime not found in library".to_string())
                })?;
            lua.to_value(&anime)
        })
        .map_err(|err| err.to_string())?;
    library
        .set("toggle_favorite", toggle_favorite)
        .map_err(|err| err.to_string())?;

    let manager_for_progress = services.library.clone();
    let save_progress = lua
        .create_function(move |lua, payload: LuaValue| {
            require_permission(can_write, "library:write")?;
            let manager = manager_for_progress.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            let raw = lua_value_to_json(lua, payload, "library progress")?;
            let req: LibraryProgressRequest = serde_json::from_value(raw)
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            let anime = block_on_async(manager.update_progress(req))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            lua.to_value(&anime)
        })
        .map_err(|err| err.to_string())?;
    library
        .set("save_progress", save_progress)
        .map_err(|err| err.to_string())?;

    let manager_for_delete = services.library.clone();
    let delete = lua
        .create_function(move |_, anilist_id: i32| {
            require_permission(can_write, "library:write")?;
            let manager = manager_for_delete.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            block_on_async(manager.delete_anime(anilist_id))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))
        })
        .map_err(|err| err.to_string())?;
    library
        .set("delete", delete)
        .map_err(|err| err.to_string())?;

    waluna
        .set("library", library)
        .map_err(|err| err.to_string())
}

pub(super) fn install_sources_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let sources = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("sources:read");
    let can_write = permissions.allows("sources:write");

    let manager_for_list = services.sources.clone();
    let list = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "sources:read")?;
            let manager = manager_for_list.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("sources service unavailable".to_string())
            })?;
            let value =
                block_on_async(manager.list_sources()).map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    sources.set("list", list).map_err(|err| err.to_string())?;

    let manager_for_enabled = services.sources.clone();
    let list_enabled = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "sources:read")?;
            let manager = manager_for_enabled.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("sources service unavailable".to_string())
            })?;
            let value = block_on_async(manager.list_enabled_sources())
                .map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    sources
        .set("list_enabled", list_enabled)
        .map_err(|err| err.to_string())?;

    let manager_for_get = services.sources.clone();
    let get = lua
        .create_function(move |lua, source_id: String| {
            require_permission(can_read, "sources:read")?;
            let manager = manager_for_get.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("sources service unavailable".to_string())
            })?;
            let value = block_on_async(manager.get_source(&source_id))
                .map_err(mlua::Error::RuntimeError)?
                .and_then(|source| serde_json::to_value(source).ok())
                .unwrap_or(Value::Null);
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    sources.set("get", get).map_err(|err| err.to_string())?;

    let manager_for_search = services.sources.clone();
    let search = lua
        .create_function(
            move |lua, (source_id, query, options): (String, String, Option<LuaValue>)| {
                require_permission(can_read, "sources:read")?;
                let manager = manager_for_search.as_ref().ok_or_else(|| {
                    mlua::Error::RuntimeError("sources service unavailable".to_string())
                })?;
                let options = optional_lua_value_to_json(lua, options, "source search options")?;
                let context = source_context_from_options(options.get("context").cloned())?;
                let limit = options
                    .get("limit")
                    .and_then(Value::as_u64)
                    .map(|value| value as usize);
                let mut results = block_on_async(manager.search(&source_id, &query, context))
                    .map_err(mlua::Error::RuntimeError)?
                    .map_err(|err| mlua::Error::RuntimeError(err.message))?;
                if let Some(limit) = limit {
                    results.truncate(limit);
                }
                lua.to_value(&json!({
                    "source": source_id,
                    "query": query,
                    "count": results.len(),
                    "data": results,
                }))
            },
        )
        .map_err(|err| err.to_string())?;
    sources
        .set("search", search)
        .map_err(|err| err.to_string())?;

    let manager_for_anime = services.sources.clone();
    let get_anime = lua
        .create_function(
            move |lua, (source_id, anime, options): (String, LuaValue, Option<LuaValue>)| {
                require_permission(can_read, "sources:read")?;
                let manager = manager_for_anime.as_ref().ok_or_else(|| {
                    mlua::Error::RuntimeError("sources service unavailable".to_string())
                })?;
                let anime = lua_value_to_json(lua, anime, "source anime")?;
                let options = optional_lua_value_to_json(lua, options, "source anime options")?;
                let context = source_context_from_options(options.get("context").cloned())?;
                let value = block_on_async(manager.get_anime(&source_id, anime, context))
                    .map_err(mlua::Error::RuntimeError)?
                    .map_err(|err| mlua::Error::RuntimeError(err.message))?;
                lua.to_value(&value)
            },
        )
        .map_err(|err| err.to_string())?;
    sources
        .set("get_anime", get_anime)
        .map_err(|err| err.to_string())?;

    let manager_for_episodes = services.sources.clone();
    let get_episodes = lua
        .create_function(
            move |lua, (source_id, anime, options): (String, LuaValue, Option<LuaValue>)| {
                require_permission(can_read, "sources:read")?;
                let manager = manager_for_episodes.as_ref().ok_or_else(|| {
                    mlua::Error::RuntimeError("sources service unavailable".to_string())
                })?;
                let anime = lua_value_to_json(lua, anime, "source anime")?;
                let options = optional_lua_value_to_json(lua, options, "source episode options")?;
                let context = source_context_from_options(options.get("context").cloned())?;
                let value = block_on_async(manager.get_episodes(&source_id, anime, context))
                    .map_err(mlua::Error::RuntimeError)?
                    .map_err(|err| mlua::Error::RuntimeError(err.message))?;
                lua.to_value(&value)
            },
        )
        .map_err(|err| err.to_string())?;
    sources
        .set("get_episodes", get_episodes)
        .map_err(|err| err.to_string())?;

    let manager_for_streams = services.sources.clone();
    let get_streams = lua
        .create_function(
            move |lua, (source_id, episode, options): (String, LuaValue, Option<LuaValue>)| {
                require_permission(can_read, "sources:read")?;
                let manager = manager_for_streams.as_ref().ok_or_else(|| {
                    mlua::Error::RuntimeError("sources service unavailable".to_string())
                })?;
                let episode = lua_value_to_json(lua, episode, "source episode")?;
                let options = optional_lua_value_to_json(lua, options, "source stream options")?;
                let context = source_context_from_options(options.get("context").cloned())?;
                let value = block_on_async(manager.get_streams(&source_id, episode, context))
                    .map_err(mlua::Error::RuntimeError)?
                    .map_err(|err| mlua::Error::RuntimeError(err.message))?;
                lua.to_value(&value)
            },
        )
        .map_err(|err| err.to_string())?;
    sources
        .set("get_streams", get_streams)
        .map_err(|err| err.to_string())?;

    let manager_for_reload = services.sources.clone();
    let reload = lua
        .create_function(move |lua, ()| {
            require_permission(can_write, "sources:write")?;
            let manager = manager_for_reload.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("sources service unavailable".to_string())
            })?;
            let value =
                block_on_async(manager.reload_sources()).map_err(mlua::Error::RuntimeError)?;
            let value = value.map_err(|err| mlua::Error::RuntimeError(err.message))?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    sources
        .set("reload", reload)
        .map_err(|err| err.to_string())?;

    waluna
        .set("sources", sources)
        .map_err(|err| err.to_string())
}

pub(super) fn install_downloads_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
) -> Result<(), String> {
    let downloads = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("downloads:read");
    let can_control = permissions.allows("downloads:control");

    let list = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "downloads:read")?;
            let client = block_on_async(crate::api::handlers::torrent::get_client())
                .map_err(mlua::Error::RuntimeError)?
                .map_err(mlua::Error::RuntimeError)?;
            let list =
                block_on_async(client.list_downloads()).map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&json!({ "count": list.len(), "data": list }))
        })
        .map_err(|err| err.to_string())?;
    downloads.set("list", list).map_err(|err| err.to_string())?;

    let status = lua
        .create_function(move |lua, id: String| {
            require_permission(can_read, "downloads:read")?;
            let client = block_on_async(crate::api::handlers::torrent::get_client())
                .map_err(mlua::Error::RuntimeError)?
                .map_err(mlua::Error::RuntimeError)?;
            let value = block_on_async(client.get_progress(&id))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    downloads
        .set("status", status)
        .map_err(|err| err.to_string())?;

    let start = lua
        .create_function(move |lua, payload: LuaValue| {
            require_permission(can_control, "downloads:control")?;
            let raw = lua_value_to_json(lua, payload, "download start")?;
            let magnet = raw
                .get("magnet")
                .or_else(|| raw.get("url"))
                .and_then(Value::as_str)
                .ok_or_else(|| {
                    mlua::Error::RuntimeError("download magnet is required".to_string())
                })?
                .trim()
                .to_string();
            if magnet.is_empty() {
                return Err(mlua::Error::RuntimeError(
                    "download magnet is required".to_string(),
                ));
            }
            let select_files = raw
                .get("selectFiles")
                .or_else(|| raw.get("select_files"))
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let only_files = if select_files { Some(vec![]) } else { None };
            let client = block_on_async(crate::api::handlers::torrent::get_client())
                .map_err(mlua::Error::RuntimeError)?
                .map_err(mlua::Error::RuntimeError)?;
            let id = block_on_async(client.start_download(&magnet, only_files))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            lua.to_value(&json!({ "ok": true, "downloadId": id, "magnet": magnet }))
        })
        .map_err(|err| err.to_string())?;
    downloads
        .set("start", start)
        .map_err(|err| err.to_string())?;

    let pause = lua
        .create_function(move |_, id: String| {
            require_permission(can_control, "downloads:control")?;
            let client = block_on_async(crate::api::handlers::torrent::get_client())
                .map_err(mlua::Error::RuntimeError)?
                .map_err(mlua::Error::RuntimeError)?;
            block_on_async(client.set_paused(&id, true))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))
        })
        .map_err(|err| err.to_string())?;
    downloads
        .set("pause", pause)
        .map_err(|err| err.to_string())?;

    let resume = lua
        .create_function(move |_, id: String| {
            require_permission(can_control, "downloads:control")?;
            let client = block_on_async(crate::api::handlers::torrent::get_client())
                .map_err(mlua::Error::RuntimeError)?
                .map_err(mlua::Error::RuntimeError)?;
            block_on_async(client.set_paused(&id, false))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))
        })
        .map_err(|err| err.to_string())?;
    downloads
        .set("resume", resume)
        .map_err(|err| err.to_string())?;

    let remove = lua
        .create_function(move |_, (id, trash): (String, Option<bool>)| {
            require_permission(can_control, "downloads:control")?;
            let client = block_on_async(crate::api::handlers::torrent::get_client())
                .map_err(mlua::Error::RuntimeError)?
                .map_err(mlua::Error::RuntimeError)?;
            block_on_async(client.stop_download(&id, trash.unwrap_or(false)))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))
        })
        .map_err(|err| err.to_string())?;
    downloads
        .set("remove", remove)
        .map_err(|err| err.to_string())?;

    waluna
        .set("downloads", downloads)
        .map_err(|err| err.to_string())
}

pub(super) fn install_settings_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let settings = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("settings:read");
    let can_write = permissions.allows("settings:write");

    let service_for_get = services.settings.clone();
    let get = lua
        .create_function(move |lua, path: Option<String>| {
            require_permission(can_read, "settings:read")?;
            let service = service_for_get.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("settings service unavailable".to_string())
            })?;
            let value = block_on_async(service.load()).map_err(mlua::Error::RuntimeError)?;
            let result = path
                .as_deref()
                .map(|path| crate::plugins::services::settings::get_dotted_path(&value, path))
                .unwrap_or(value);
            lua.to_value(&result)
        })
        .map_err(|err| err.to_string())?;
    settings.set("get", get).map_err(|err| err.to_string())?;
    let service_for_all = services.settings.clone();
    let all = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "settings:read")?;
            let service = service_for_all.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("settings service unavailable".to_string())
            })?;
            let value = block_on_async(service.load()).map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    settings.set("all", all).map_err(|err| err.to_string())?;

    let service_for_patch = services.settings.clone();
    let patch = lua
        .create_function(move |lua, payload: LuaValue| {
            require_permission(can_write, "settings:write")?;
            let service = service_for_patch.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("settings service unavailable".to_string())
            })?;
            let raw = lua_value_to_json(lua, payload, "settings patch")?;
            let value = block_on_async(service.patch(raw))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    settings
        .set("patch", patch)
        .map_err(|err| err.to_string())?;

    let service_for_set = services.settings.clone();
    let set = lua
        .create_function(move |lua, (path, value): (String, LuaValue)| {
            require_permission(can_write, "settings:write")?;
            let service = service_for_set.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("settings service unavailable".to_string())
            })?;
            let value = lua_value_to_json(lua, value, "settings value")?;
            let value = block_on_async(service.set_path(&path, value))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    settings.set("set", set).map_err(|err| err.to_string())?;

    waluna
        .set("settings", settings)
        .map_err(|err| err.to_string())
}

/// Instala `waluna.profiles.*`.
///
/// API Lua:
/// - `list()`, `get_active()`
/// - `create({ name, avatar, accentColor })`
/// - `update(id, { name, avatar, accentColor })`
/// - `activate(id)`, `delete(id)`
/// - `register_avatar_manifest("avatars.json")`
/// - `register_avatar_groups({ ... })`
pub(super) fn install_profiles_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    plugin: &LoadedPlugin,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let profiles = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("profiles:read");
    let can_write = permissions.allows("profiles:write");
    let can_avatar = permissions.allows("profiles:avatars");
    let can_banner = permissions.allows("profiles:banners");
    let can_decorations = permissions.allows("profiles:decorations");

    let manager_for_list = services.profiles.clone();
    let list = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "profiles:read")?;
            let manager = manager_for_list.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profiles service unavailable".to_string())
            })?;
            let profiles =
                block_on_async(manager.list_profiles()).map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&profiles)
        })
        .map_err(|err| err.to_string())?;
    profiles.set("list", list).map_err(|err| err.to_string())?;

    let manager_for_active = services.profiles.clone();
    let get_active = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "profiles:read")?;
            let manager = manager_for_active.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profiles service unavailable".to_string())
            })?;
            let profile =
                block_on_async(manager.active_profile()).map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&profile)
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("get_active", get_active)
        .map_err(|err| err.to_string())?;

    let manager_for_create = services.profiles.clone();
    let create = lua
        .create_function(move |lua, payload: LuaValue| {
            require_permission(can_write, "profiles:write")?;
            let manager = manager_for_create.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profiles service unavailable".to_string())
            })?;
            let request: CreateProfileRequest = lua.from_value(payload).map_err(|err| {
                mlua::Error::RuntimeError(format!("invalid profile create payload: {}", err))
            })?;
            let profile = block_on_async(manager.create_profile(request))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            lua.to_value(&profile)
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("create", create)
        .map_err(|err| err.to_string())?;

    let manager_for_update = services.profiles.clone();
    let update = lua
        .create_function(move |lua, (id, payload): (String, LuaValue)| {
            require_permission(can_write, "profiles:write")?;
            let manager = manager_for_update.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profiles service unavailable".to_string())
            })?;
            let request: UpdateProfileRequest = lua.from_value(payload).map_err(|err| {
                mlua::Error::RuntimeError(format!("invalid profile update payload: {}", err))
            })?;
            let profile = block_on_async(manager.update_profile(&id, request))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            lua.to_value(&profile)
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("update", update)
        .map_err(|err| err.to_string())?;

    let manager_for_activate = services.profiles.clone();
    let activate = lua
        .create_function(move |lua, id: String| {
            require_permission(can_write, "profiles:write")?;
            let manager = manager_for_activate.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profiles service unavailable".to_string())
            })?;
            let profile = block_on_async(manager.set_active_profile(&id))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            lua.to_value(&profile)
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("activate", activate)
        .map_err(|err| err.to_string())?;

    let manager_for_delete = services.profiles.clone();
    let delete = lua
        .create_function(move |_, id: String| {
            require_permission(can_write, "profiles:write")?;
            let manager = manager_for_delete.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profiles service unavailable".to_string())
            })?;
            block_on_async(manager.delete_profile(&id))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("delete", delete)
        .map_err(|err| err.to_string())?;

    let registry_for_manifest = services.profile_avatars.clone();
    let plugin_id = plugin.manifest.id.clone();
    let plugin_dir = plugin.plugin_dir.clone();
    let register_avatar_manifest = lua
        .create_function(move |_, manifest_file: Option<String>| {
            require_permission(can_avatar, "profiles:avatars")?;
            let registry = registry_for_manifest.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profile avatar registry unavailable".to_string())
            })?;
            let manifest_file = manifest_file.unwrap_or_else(|| "avatars.json".to_string());
            registry
                .register_manifest_blocking(&plugin_id, &plugin_dir, &manifest_file)
                .map_err(mlua::Error::RuntimeError)
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("register_avatar_manifest", register_avatar_manifest.clone())
        .map_err(|err| err.to_string())?;
    profiles
        .set("register_avatar_pack", register_avatar_manifest)
        .map_err(|err| err.to_string())?;

    let registry_for_groups = services.profile_avatars.clone();
    let plugin_id = plugin.manifest.id.clone();
    let register_avatar_groups = lua
        .create_function(move |lua, payload: LuaValue| {
            require_permission(can_avatar, "profiles:avatars")?;
            let registry = registry_for_groups.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profile avatar registry unavailable".to_string())
            })?;
            let raw: Value = lua.from_value(payload).map_err(|err| {
                mlua::Error::RuntimeError(format!("invalid avatar group payload: {}", err))
            })?;
            let groups = parse_avatar_groups_value(raw).map_err(mlua::Error::RuntimeError)?;
            registry
                .register_groups_blocking(&plugin_id, groups)
                .map_err(mlua::Error::RuntimeError)
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("register_avatar_groups", register_avatar_groups)
        .map_err(|err| err.to_string())?;

    let registry_for_list = services.profile_avatars.clone();
    let list_avatar_groups = lua
        .create_function(move |lua, ()| {
            require_permission(can_read || can_avatar, "profiles:read")?;
            let registry = registry_for_list.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profile avatar registry unavailable".to_string())
            })?;
            let groups =
                block_on_async(registry.list_groups()).map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&groups)
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("list_avatar_groups", list_avatar_groups)
        .map_err(|err| err.to_string())?;

    let banner_registry_for_manifest = services.profile_banners.clone();
    let plugin_id = plugin.manifest.id.clone();
    let plugin_dir = plugin.plugin_dir.clone();
    let register_banner_manifest = lua
        .create_function(move |_, manifest_file: Option<String>| {
            require_permission(can_banner, "profiles:banners")?;
            let registry = banner_registry_for_manifest.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profile banner registry unavailable".to_string())
            })?;
            let manifest_file = manifest_file.unwrap_or_else(|| "banners.json".to_string());
            registry
                .register_manifest_blocking(&plugin_id, &plugin_dir, &manifest_file)
                .map_err(mlua::Error::RuntimeError)
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("register_banner_manifest", register_banner_manifest.clone())
        .map_err(|err| err.to_string())?;
    profiles
        .set("register_banner_pack", register_banner_manifest)
        .map_err(|err| err.to_string())?;

    let banner_registry_for_groups = services.profile_banners.clone();
    let plugin_id = plugin.manifest.id.clone();
    let register_banner_groups = lua
        .create_function(move |lua, payload: LuaValue| {
            require_permission(can_banner, "profiles:banners")?;
            let registry = banner_registry_for_groups.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profile banner registry unavailable".to_string())
            })?;
            let raw: Value = lua.from_value(payload).map_err(|err| {
                mlua::Error::RuntimeError(format!("invalid banner group payload: {}", err))
            })?;
            let groups = parse_banner_groups_value(raw).map_err(mlua::Error::RuntimeError)?;
            registry
                .register_groups_blocking(&plugin_id, groups)
                .map_err(mlua::Error::RuntimeError)
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("register_banner_groups", register_banner_groups)
        .map_err(|err| err.to_string())?;

    let banner_registry_for_list = services.profile_banners.clone();
    let list_banner_groups = lua
        .create_function(move |lua, ()| {
            require_permission(can_read || can_banner, "profiles:read")?;
            let registry = banner_registry_for_list.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profile banner registry unavailable".to_string())
            })?;
            let groups =
                block_on_async(registry.list_groups()).map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&groups)
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("list_banner_groups", list_banner_groups)
        .map_err(|err| err.to_string())?;

    let cosmetics_for_manifest = services.cosmetics.clone();
    let plugin_id_dec = plugin.manifest.id.clone();
    let plugin_dir_dec = plugin.plugin_dir.clone();
    let register_decoration_manifest = lua
        .create_function(move |_, manifest_file: Option<String>| {
            require_permission(can_decorations, "profiles:decorations")?;
            let cosmetics = cosmetics_for_manifest.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("cosmetics service unavailable".to_string())
            })?;
            let manifest_file = manifest_file.unwrap_or_else(|| "pack.json".to_string());
            block_on_async(cosmetics.register_plugin_manifest_file(
                &plugin_id_dec,
                &plugin_dir_dec,
                &manifest_file,
            ))
            .map_err(mlua::Error::RuntimeError)?
            .map_err(|err| mlua::Error::RuntimeError(err.to_string()))
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set(
            "register_decoration_manifest",
            register_decoration_manifest.clone(),
        )
        .map_err(|err| err.to_string())?;

    let cosmetics_for_pack = services.cosmetics.clone();
    let plugin_id_pack = plugin.manifest.id.clone();
    let register_decoration_pack = lua
        .create_function(move |lua, payload: LuaValue| {
            require_permission(can_decorations, "profiles:decorations")?;
            let cosmetics = cosmetics_for_pack.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("cosmetics service unavailable".to_string())
            })?;
            let raw = lua_value_to_json(lua, payload, "decoration pack")?;
            let manifest: crate::infra::cosmetics::CosmeticPackManifest =
                serde_json::from_value(raw).map_err(|err| {
                    mlua::Error::RuntimeError(format!("invalid decoration pack payload: {err}"))
                })?;
            block_on_async(cosmetics.register_plugin_pack(&plugin_id_pack, manifest, None))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("register_decoration_pack", register_decoration_pack)
        .map_err(|err| err.to_string())?;

    let cosmetics_for_url = services.cosmetics.clone();
    let plugin_id_url = plugin.manifest.id.clone();
    let register_decoration_url = lua
        .create_function(move |_, url: String| {
            require_permission(can_decorations, "profiles:decorations")?;
            let cosmetics = cosmetics_for_url.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("cosmetics service unavailable".to_string())
            })?;
            block_on_async(cosmetics.register_plugin_pack_url(&plugin_id_url, &url))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("register_decoration_url", register_decoration_url)
        .map_err(|err| err.to_string())?;

    waluna
        .set("profiles", profiles)
        .map_err(|err| err.to_string())
}
