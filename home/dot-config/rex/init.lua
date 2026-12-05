-- tmux-style ctrl+space prefix. Rex's existing Mac shortcuts stay intact.
-- Sources: tmux-pain-control, tmux-sensible, and selected standard tmux bindings.
-- H/J/K/L resizing repeats for 500 ms after the last resize, without a mode.

local function checked(result, err)
  if result == nil then error(err or "Rex operation failed", 0) end
  return result
end

local function shell_layout(ctx)
  local process = checked(rex.block.call("com.superlogical.terminal", "process", {
    block_id = ctx.block_id,
  }))
  local cwd = process.foreground and process.foreground.cwd
    or process.child and process.child.cwd
  if not cwd then error("Cannot determine the current terminal's directory", 0) end
  return rex.layout.block{
    flavor = "com.superlogical.terminal.shell",
    options = { cwd = cwd },
  }
end

local function current_window(ctx)
  local view = checked(rex.session.view{ session_id = ctx.session_id })
  for index, window in ipairs(view.windows or {}) do
    for _, layer in ipairs(window.layers or {}) do
      for _, block in ipairs(layer.blocks or {}) do
        if block.block_id == ctx.block_id then
          return window, layer, view.windows, index
        end
      end
    end
  end
  error("Cannot find the current pane in the session layout", 0)
end

rex.action{
  name = "tmux_new_tab",
  title = "New Tab in Current Directory",
  category = "Tab",
  run = function(ctx)
    local session_id = assert(ctx.session_id, "No current Rex session")
    local created = checked(rex.session.new_window{
      session_id = session_id,
      layout = shell_layout(ctx),
      focus = true,
    })
    -- Server focus alone doesn't select the new tab in the Mac app.
    rex.client.queue("session.select", {
      session_id = session_id,
      window_id = assert(created.window_id, "New tab has no window ID"),
    })
    return created
  end,
}

rex.action{
  name = "tmux_split",
  title = "Split in Current Directory",
  category = "Pane",
  args = { direction = "string", full_window = "boolean?" },
  run = function(ctx, args)
    if args.direction ~= "right" and args.direction ~= "down" then
      error("Split direction must be right or down", 0)
    end
    local anchor = ctx.block_id
    if args.full_window then
      local _, layer = current_window(ctx)
      if layer.kind ~= "tiled" or not layer.layout then
        error("Full-window splitting requires a tiled pane", 0)
      end
      local root = layer.layout
      anchor = root.split and root.split.split_id or root.block_id
    end
    return checked(rex.session.new_split{
      session_id = ctx.session_id,
      anchor_id = anchor,
      direction = args.direction == "right" and "horizontal" or "vertical",
      side = "after",
      layout = shell_layout(ctx),
      focus = true,
    })
  end,
}

rex.action{
  name = "tmux_swap_tab",
  title = "Swap Tab with Neighbor",
  category = "Tab",
  args = { direction = "string" },
  repeats = true,
  run = function(ctx, args)
    if args.direction ~= "backward" and args.direction ~= "forward" then
      error("Tab direction must be backward or forward", 0)
    end
    local _, _, windows, index = current_window(ctx)
    if #windows < 2 then return end
    local offset = args.direction == "backward" and -1 or 1
    local neighbor = (index - 1 + offset) % #windows + 1
    local first, last = math.min(index, neighbor), math.max(index, neighbor)
    -- Swap rather than rotate, including between the first and last tabs.
    -- Keep the source tab focused, matching tmux's swap-window -d.
    checked(rex.session.move_window{
      session_id = ctx.session_id,
      window_id = windows[last].window_id,
      before_window_id = windows[first].window_id,
    })
    checked(rex.session.move_window{
      session_id = ctx.session_id,
      window_id = windows[first].window_id,
      before_window_id = windows[last + 1] and windows[last + 1].window_id,
    })
  end,
}

-- Use the invoking pane as the starting point, not potentially stale server
-- focus. Explicitly select the destination in the Mac app as well.
local function cycle_tab(ctx, offset)
  assert(ctx.session_id, "No current Rex session")
  local _, _, windows, index = current_window(ctx)
  local target = windows[(index - 1 + offset) % #windows + 1]
  rex.client.queue("session.select", {
    session_id = ctx.session_id,
    window_id = target.window_id,
  })
end

rex.action{
  name = "tmux_next_tab",
  title = "Next Tab in Current Session",
  category = "Tab",
  repeats = true,
  run = function(ctx) cycle_tab(ctx, 1) end,
}

rex.action{
  name = "tmux_previous_tab",
  title = "Previous Tab in Current Session",
  category = "Tab",
  repeats = true,
  run = function(ctx) cycle_tab(ctx, -1) end,
}

rex.action{
  name = "tmux_close_pane",
  title = "Close Pane or Last-Pane Tab",
  category = "Pane",
  run = function(ctx)
    -- Unlike pane.close, block.close also removes the tab after its last pane.
    return checked(rex.call("block.close", {
      session_id = assert(ctx.session_id, "No current Rex session"),
      block_id = assert(ctx.block_id, "No current Rex pane"),
    }))
  end,
}

-- Pane navigation; the Ctrl variants let you keep Ctrl held after the prefix.
rex.bind("ctrl+space>h", "pane.focus", { direction = "left", wrap = true })
rex.bind("ctrl+space>j", "pane.focus", { direction = "down", wrap = true })
rex.bind("ctrl+space>k", "pane.focus", { direction = "up", wrap = true })
rex.bind("ctrl+space>l", "pane.focus", { direction = "right", wrap = true })
rex.bind("ctrl+space>ctrl+h", "pane.focus", { direction = "left", wrap = true })
rex.bind("ctrl+space>ctrl+j", "pane.focus", { direction = "down", wrap = true })
rex.bind("ctrl+space>ctrl+k", "pane.focus", { direction = "up", wrap = true })
rex.bind("ctrl+space>ctrl+l", "pane.focus", { direction = "right", wrap = true })

-- Repeat only in the invoking pane, for 500 ms after each resize.
-- Rex uses GopherLua: os.clock() measures monotonic elapsed time (not CPU time).
-- No mode is entered; expired repeats return false so the terminal gets the key.
local resize_repeats = {}

local function resize_pane(ctx, direction)
  local _, layer = current_window(ctx)
  if layer.kind ~= "tiled" or not layer.layout then return end
  local horizontal = direction == "left" or direction == "right"
  local axis = horizontal and "horizontal" or "vertical"
  local negative = direction == "left" or direction == "up"
  local candidates = {}
  local function find(node)
    if node.block_id then return node.block_id == ctx.block_id end
    local split = node.split
    if not split then return false end
    local before = find(split.before)
    if not before and not find(split.after) then return false end
    if split.direction == axis then
      -- Deepest borders come first. Prefer the border in the requested
      -- direction, falling back to the opposite border at the window edge.
      candidates[#candidates + 1] = { split = split, preferred = before ~= negative }
    end
    return true
  end
  find(layer.layout)
  local split
  for _, candidate in ipairs(candidates) do
    split = split or candidate.split
    if candidate.preferred then split = candidate.split; break end
  end
  if not split then return end
  local function first_block(node)
    if node.block_id then return node.block_id end
    return first_block(node.split.before)
  end
  checked(rex.session.resize_pane{
    session_id = ctx.session_id,
    direction = axis,
    before_block_id = first_block(split.before),
    after_block_id = first_block(split.after),
    ratio = math.max(0.05, math.min(0.95, split.ratio + (negative and -0.05 or 0.05))),
  })
end

local function resize_and_repeat(ctx, direction)
  resize_pane(ctx, direction)
  resize_repeats[ctx.client_id or ctx.session_id] = {
    session_id = ctx.session_id,
    block_id = ctx.block_id,
    deadline = os.clock() + 0.5,
  }
  return true
end

for _, binding in ipairs{
  { key = "h", direction = "left" },
  { key = "j", direction = "down" },
  { key = "k", direction = "up" },
  { key = "l", direction = "right" },
} do
  local direction = binding.direction
  rex.bind("ctrl+space>shift+" .. binding.key, function(ctx)
    return resize_and_repeat(ctx, direction)
  end)
  rex.bind("shift+" .. binding.key, function(ctx)
    local repeat_key = ctx.client_id or ctx.session_id
    local repeat_state = resize_repeats[repeat_key]
    if not repeat_state then return false end
    if os.clock() >= repeat_state.deadline
      or repeat_state.session_id ~= ctx.session_id
      or repeat_state.block_id ~= ctx.block_id then
      resize_repeats[repeat_key] = nil
      return false
    end
    return resize_and_repeat(ctx, direction)
  end)
end

-- US keycaps: | = shift+backslash, % = shift+5, " = shift+', _ = shift+-.
rex.bind("ctrl+space>shift+\\", "tmux_split", { direction = "right" })
rex.bind("ctrl+space>shift+5", "tmux_split", { direction = "right" })
rex.bind("ctrl+space>-", "tmux_split", { direction = "down" })
rex.bind("ctrl+space>shift+'", "tmux_split", { direction = "down" })
rex.bind("ctrl+space>\\", "tmux_split", { direction = "right", full_window = true })
rex.bind("ctrl+space>shift+-", "tmux_split", { direction = "down", full_window = true })

-- Tabs (tmux windows), configuration, and sessions.
rex.bind("ctrl+space>c", "tmux_new_tab")
rex.bind("ctrl+space>ctrl+p", "tmux_previous_tab")
rex.bind("ctrl+space>ctrl+n", "tmux_next_tab")
rex.bind("ctrl+space>shift+,", "tmux_swap_tab", { direction = "backward" })
rex.bind("ctrl+space>shift+.", "tmux_swap_tab", { direction = "forward" })
rex.bind("ctrl+space>shift+r", "client.config.reload")
rex.bind("ctrl+space>s", "session.switch")

-- Standard tmux bindings. US keycaps: $ = shift+4, ! = shift+1,
-- ( = shift+9, and ) = shift+0. Tab closing (&) and numeric selection are undecided.
rex.bind("ctrl+space>z", "pane.zoom")
rex.bind("ctrl+space>f", "pane.float")
rex.bind("ctrl+space>m", "pane.minimize_floating")
-- Close without confirmation, including the tab when this is its last pane.
rex.bind("ctrl+space>x", "tmux_close_pane")
rex.bind("ctrl+space>n", "tmux_next_tab")
rex.bind("ctrl+space>p", "tmux_previous_tab")
rex.bind("ctrl+space>o", "pane.focus_next")
rex.bind("ctrl+space>left", "pane.focus", { direction = "left", wrap = true })
rex.bind("ctrl+space>down", "pane.focus", { direction = "down", wrap = true })
rex.bind("ctrl+space>up", "pane.focus", { direction = "up", wrap = true })
rex.bind("ctrl+space>right", "pane.focus", { direction = "right", wrap = true })
rex.bind("ctrl+space>,", "client.tab.rename")
rex.bind("ctrl+space>shift+4", "session.rename")
rex.bind("ctrl+space>shift+1", "pane.move_to_new_tab")
rex.bind("ctrl+space>shift+9", "session.previous")
rex.bind("ctrl+space>shift+0", "session.next")

-- tmux vi copy mode. Rex supplies the usual vi motions, search, Enter to
-- copy, and q to exit. Copy/paste uses the Mac clipboard, not a tmux buffer.
rex.bind("ctrl+space>[", "pane.copy_mode.enter")
rex.bind("ctrl+space>]", "pane.paste")
-- Rex toggles selection; tmux's Space only begins it.
rex.bind("copy/space", "pane.copy_mode.select", { mode = "char" })
rex.bind("copy/v", "pane.copy_mode.select", { mode = "block" })
rex.bind("copy/ctrl+j", "pane.copy_mode.yank")
rex.bind("copy/ctrl+c", "pane.copy_mode.exit")
rex.bind("copy/shift+d", "pane.copy_mode.copy_to_line_end")
rex.bind("copy/ctrl+h", "pane.copy_mode.move", { to = "left" })
rex.bind("copy/backspace", "pane.copy_mode.move", { to = "left" })

-- Press the prefix twice to send a literal ctrl+space to the terminal.
rex.bind("ctrl+space>ctrl+space", "pane.send_key", { key = "ctrl+space" })
