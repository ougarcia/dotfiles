vim.pack.add({
  {
    src = 'https://github.com/L3MON4D3/LuaSnip',
    version = vim.version.range('2.*'),
  },
})
require('luasnip').setup({})

vim.pack.add({
  {
    src = 'https://github.com/saghen/blink.cmp',
    version = vim.version.range('1.*'),
  },
})
require('blink.cmp').setup({
  keymap = {
    preset = 'default',
    -- Personal acceptance keys; Tab jumps through snippets when the menu is closed.
    ['<Tab>'] = { 'select_and_accept', 'snippet_forward', 'fallback' },
    ['<CR>'] = { 'select_and_accept', 'fallback' },
    ['<C-y>'] = { 'select_and_accept', 'fallback' },
    ['<C-n>'] = { 'select_next', 'show', 'fallback' },
  },
  appearance = { nerd_font_variant = 'mono' },
  completion = {
    documentation = { auto_show = false, auto_show_delay_ms = 500 },
  },
  sources = { default = { 'lsp', 'path', 'snippets' } },
  snippets = { preset = 'luasnip' },
  fuzzy = { implementation = 'lua' },
  signature = { enabled = true },
})
