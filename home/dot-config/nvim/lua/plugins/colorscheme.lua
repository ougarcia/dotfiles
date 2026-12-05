return {
  'deparr/tairiki.nvim',
  lazy = false, -- load  during startup if main colorscheme
  priority = 1000, -- make sure to load this before all the other start plugins
  config = function()
    vim.opt.background = 'dark'
    require('tairiki').setup({
      palette = 'tomorrow',
      plugins = { auto = true },
      -- Tairiki still defines the old IndentBlankline* groups; ibl uses Ibl*.
      highlights = function(hl)
        hl.IblIndent = { fg = '#303337' }
        hl.IblScope = { fg = '#3c4147' }
      end,
    })
    vim.cmd.colorscheme('tairiki')
  end,
}
