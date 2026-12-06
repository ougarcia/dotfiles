vim.pack.add({ 'https://github.com/deparr/tairiki.nvim' })
vim.opt.background = 'dark'
require('tairiki').setup({
  palette = 'tomorrow',
  -- Tairiki's automatic plugin detection only supports Lazy.
  plugins = {
    auto = false,
    blink = true,
    dashboard = true,
    gitsigns = true,
    indent_blankline = true,
    mini = true,
    telescope = true,
    which_key = true,
  },
  highlights = function(hl)
    hl.IblIndent = { fg = '#303337' }
    hl.IblScope = { fg = '#3c4147' }
  end,
})
vim.cmd.colorscheme('tairiki')
