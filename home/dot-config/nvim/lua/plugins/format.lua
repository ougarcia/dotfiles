vim.pack.add({ 'https://github.com/stevearc/conform.nvim' })
require('conform').setup({
  notify_on_error = false,
  -- Keep format-on-save enabled, including the existing C/C++ exception.
  format_on_save = function(bufnr)
    local disable_lsp = { c = true, cpp = true }
    return {
      timeout_ms = 500,
      lsp_format = disable_lsp[vim.bo[bufnr].filetype] and 'never'
        or 'fallback',
    }
  end,
  default_format_opts = { lsp_format = 'fallback' },
  formatters_by_ft = {
    lua = { 'stylua' },
    -- Conform prefers project-local Prettier, then Mason's fallback.
    css = { 'prettier' },
    html = { 'prettier' },
    javascript = { 'prettier' },
    javascriptreact = { 'prettier' },
    json = { 'prettier' },
    jsonc = { 'prettier' },
    markdown = { 'prettier' },
    typescript = { 'prettier' },
    typescriptreact = { 'prettier' },
    yaml = { 'prettier' },
    python = { 'ruff_format' },
  },
})
vim.keymap.set({ 'n', 'v' }, '<leader>f', function()
  require('conform').format({ async = true })
end, { desc = '[F]ormat buffer' })
