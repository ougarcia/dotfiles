vim.pack.add({ 'https://github.com/j-hui/fidget.nvim' })
require('fidget').setup({
  progress = { poll_rate = false }, -- Notifications only; no background LSP progress.
  notification = { override_vim_notify = true },
})

local highlight_group =
  vim.api.nvim_create_augroup('kickstart-lsp-highlight', { clear = true })

vim.api.nvim_create_autocmd('LspAttach', {
  group = vim.api.nvim_create_augroup('kickstart-lsp-attach', { clear = true }),
  callback = function(event)
    local map = function(keys, func, desc, mode)
      mode = mode or 'n'
      vim.keymap.set(
        mode,
        keys,
        func,
        { buffer = event.buf, desc = 'LSP: ' .. desc }
      )
    end

    map('grn', vim.lsp.buf.rename, '[R]e[n]ame')

    map('gra', vim.lsp.buf.code_action, '[G]oto Code [A]ction', { 'n', 'x' })

    map('grD', vim.lsp.buf.declaration, '[G]oto [D]eclaration')

    local client = vim.lsp.get_client_by_id(event.data.client_id)
    if
      client
      and client:supports_method('textDocument/documentHighlight', event.buf)
    then
      -- One set per buffer, even after restarts or multiple attachments.
      vim.api.nvim_clear_autocmds({
        group = highlight_group,
        buffer = event.buf,
      })
      vim.api.nvim_create_autocmd({ 'CursorHold', 'CursorHoldI' }, {
        group = highlight_group,
        buffer = event.buf,
        callback = vim.lsp.buf.document_highlight,
      })

      vim.api.nvim_create_autocmd({ 'CursorMoved', 'CursorMovedI' }, {
        group = highlight_group,
        buffer = event.buf,
        callback = vim.lsp.buf.clear_references,
      })
    end

    if
      client and client:supports_method('textDocument/inlayHint', event.buf)
    then
      map('<leader>th', function()
        vim.lsp.inlay_hint.enable(
          not vim.lsp.inlay_hint.is_enabled({ bufnr = event.buf })
        )
      end, '[T]oggle Inlay [H]ints')
    end
  end,
})

-- Keep per-buffer cleanup safe across server restarts and multiple clients.
vim.api.nvim_create_autocmd('LspDetach', {
  group = vim.api.nvim_create_augroup('kickstart-lsp-detach', { clear = true }),
  callback = function(event)
    for _, client in ipairs(vim.lsp.get_clients({ bufnr = event.buf })) do
      if
        client.id ~= event.data.client_id
        and client:supports_method('textDocument/documentHighlight', event.buf)
      then
        return
      end
    end
    vim.api.nvim_clear_autocmds({
      group = highlight_group,
      buffer = event.buf,
    })
    if vim.api.nvim_buf_is_valid(event.buf) then
      vim.api.nvim_buf_call(event.buf, vim.lsp.buf.clear_references)
    end
  end,
})

local servers = {
  pyright = {},
  ts_ls = {},

  lua_ls = {
    on_init = function(client)
      client.server_capabilities.documentFormattingProvider = false -- Disable formatting (formatting is done by stylua)

      if client.workspace_folders then
        local path = client.workspace_folders[1].name
        if
          path ~= vim.fn.stdpath('config')
          and (
            vim.uv.fs_stat(path .. '/.luarc.json')
            or vim.uv.fs_stat(path .. '/.luarc.jsonc')
          )
        then
          return
        end
      end

      local current_settings = client.config.settings --[[@as lspconfig.settings.lua_ls]]
      client.config.settings.Lua =
        vim.tbl_deep_extend('force', current_settings.Lua, {
          runtime = {
            version = 'LuaJIT',
            path = { 'lua/?.lua', 'lua/?/init.lua' },
          },
          workspace = {
            checkThirdParty = false,
            library = vim.api.nvim_get_runtime_file('', true),
          },
        })
    end,
    settings = {
      Lua = {
        format = { enable = false }, -- Disable formatting (formatting is done by stylua)
      },
    },
  },
}

vim.pack.add({
  'https://github.com/neovim/nvim-lspconfig',
  'https://github.com/mason-org/mason.nvim',
  'https://github.com/mason-org/mason-lspconfig.nvim',
  'https://github.com/WhoIsSethDaniel/mason-tool-installer.nvim',
})

require('mason').setup({})

require('mason-lspconfig').setup({
  automatic_enable = false, -- Change this to true if you want to automatically enable servers that are installed manually (e.g. via :Mason / :MasonInstall)
})

local ensure_installed = vim.tbl_keys(servers or {})
-- StyLua stays a Conform formatter; older installed versions have no --lsp mode.
vim.list_extend(ensure_installed, { 'stylua', 'prettier' })

require('mason-tool-installer').setup({ ensure_installed = ensure_installed })

vim.lsp.config(
  '*',
  { capabilities = require('blink.cmp').get_lsp_capabilities() }
)

for name, server in pairs(servers) do
  vim.lsp.config(name, server)
  vim.lsp.enable(name)
end
