-- Based on nvim-lua/kickstart.nvim; personal overrides live in the modules.
vim.loader.enable()
require('general_settings')

-- Register build hooks before vim.pack installs anything, including lockfile plugins.
local function run_build(name, cmd, cwd)
  local result = vim.system(cmd, { cwd = cwd }):wait()
  if result.code ~= 0 then
    local output = result.stderr ~= '' and result.stderr or result.stdout
    vim.notify(
      ('Build failed for %s:\n%s'):format(name, output or 'No build output'),
      vim.log.levels.ERROR
    )
  end
end

vim.api.nvim_create_autocmd('PackChanged', {
  group = vim.api.nvim_create_augroup('config-pack-build', { clear = true }),
  callback = function(event)
    local data = event.data
    if data.kind ~= 'install' and data.kind ~= 'update' then
      return
    end
    if
      data.spec.name == 'telescope-fzf-native.nvim'
      and vim.fn.executable('make') == 1
    then
      run_build(data.spec.name, { 'make' }, data.path)
    elseif data.spec.name == 'LuaSnip' then
      if vim.fn.has('win32') ~= 1 and vim.fn.executable('make') == 1 then
        run_build(data.spec.name, { 'make', 'install_jsregexp' }, data.path)
      end
    elseif data.spec.name == 'nvim-treesitter' then
      if not data.active then
        vim.cmd.packadd('nvim-treesitter')
      end
      vim.cmd('TSUpdate')
    end
  end,
})

-- Explicit order replaces Lazy's dependency and event handling.
require('plugins.misc')
require('plugins.mini')
require('plugins.telescope')
require('plugins.completion')
require('plugins.lsp')
require('plugins.format')
require('plugins.treesitter')
require('plugins.noice')
require('plugins.indent_line')
require('plugins.statusline')
require('plugins.colorscheme')
require('plugins.which_key')
require('plugins.dashboard')

-- Inspect plugins: :lua vim.pack.update(nil, { offline = true })
-- Update plugins:  :lua vim.pack.update()  (:write applies; :quit cancels)
-- vim: ts=2 sts=2 sw=2 et
