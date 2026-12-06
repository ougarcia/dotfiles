vim.pack.add({ 'https://github.com/nvim-mini/mini.nvim' })
require('mini.icons').setup()
-- Compatibility for Telescope, Dashboard, and Barbecue.
MiniIcons.mock_nvim_web_devicons()
require('mini.ai').setup({
  mappings = { around_next = 'aa', inside_next = 'ii' },
  n_lines = 500,
})
require('mini.surround').setup()

local files = require('mini.files')
files.setup()
vim.keymap.set('n', '-', function()
  files.open(vim.api.nvim_buf_get_name(0))
  files.reveal_cwd()
end, { desc = 'Open parent directory' })
