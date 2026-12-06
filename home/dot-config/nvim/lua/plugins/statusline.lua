vim.pack.add({
  'https://github.com/SmiteshP/nvim-navic',
  {
    src = 'https://github.com/utilyre/barbecue.nvim',
    version = vim.version.range('*'),
  },
})
require('barbecue').setup()
vim.opt.laststatus = 0
