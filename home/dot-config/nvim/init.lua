vim.loader.enable()
require('general_settings')

-- Install lazy.nvim plugin manager
local lazypath = vim.fn.stdpath('data') .. '/lazy/lazy.nvim'
if not vim.uv.fs_stat(lazypath) then
  local lazyrepo = 'https://github.com/folke/lazy.nvim.git'
  local output = vim.fn.system({
    'git',
    'clone',
    '--filter=blob:none',
    '--branch=stable',
    lazyrepo,
    lazypath,
  })
  if vim.v.shell_error ~= 0 then
    error('Failed to install lazy.nvim:\n' .. output)
  end
end
vim.opt.rtp:prepend(lazypath)

-- :help lazy.nvim-lazy.nvim-structuring-your-plugins
require('lazy').setup('plugins', {
  rocks = { enabled = false }, -- No configured plugins need LuaRocks.
})

-- vim: ts=2 sts=2 sw=2 et
