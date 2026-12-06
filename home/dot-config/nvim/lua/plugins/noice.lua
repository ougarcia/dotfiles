vim.pack.add({
  'https://github.com/MunifTanjim/nui.nvim',
  'https://github.com/rcarriga/nvim-notify',
  'https://github.com/folke/noice.nvim',
})
require('noice').setup({
  lsp = {
    override = {
      ['vim.lsp.util.convert_input_to_markdown_lines'] = true,
      ['vim.lsp.util.stylize_markdown'] = true,
    },
  },
  routes = {
    {
      view = 'notify',
      filter = { event = 'msg_showmode' },
    },
  },
  views = {
    cmdline_popup = {
      border = { style = 'none', padding = { 2, 3 } },
      filter_options = {},
      win_options = {
        winhighlight = 'NormalFloat:NormalFloat,FloatBorder:FloatBorder',
      },
    },
  },
})
