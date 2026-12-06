vim.pack.add({
  {
    src = 'https://github.com/nvim-treesitter/nvim-treesitter',
    version = 'main',
  },
})
local treesitter = require('nvim-treesitter')
vim.treesitter.language.register('json', 'jsonc')

-- Preinstall parsers for our languages and Noice; other supported filetypes install on demand.
treesitter.install({
  'bash',
  'c',
  'css',
  'diff',
  'html',
  'javascript',
  'json',
  'lua',
  'luadoc',
  'markdown',
  'markdown_inline',
  'python',
  'query',
  'regex',
  'toml',
  'tsx',
  'typescript',
  'vim',
  'vimdoc',
  'yaml',
})

local function attach(buf, language)
  if not vim.api.nvim_buf_is_valid(buf) then
    return
  end
  local ok, available = pcall(vim.treesitter.language.add, language)
  if not ok or not available then
    return
  end
  vim.treesitter.start(buf, language)
  if vim.treesitter.query.get(language, 'indents') then
    vim.bo[buf].indentexpr = "v:lua.require'nvim-treesitter'.indentexpr()"
  end
end

local available_parsers = treesitter.get_available()
vim.api.nvim_create_autocmd('FileType', {
  group = vim.api.nvim_create_augroup('config-treesitter', { clear = true }),
  callback = function(event)
    local buf = event.buf
    local language = vim.treesitter.language.get_lang(event.match)
    if not language then
      return
    end
    if vim.tbl_contains(treesitter.get_installed('parsers'), language) then
      attach(buf, language)
    elseif vim.tbl_contains(available_parsers, language) then
      treesitter.install(language):await(function()
        attach(buf, language)
      end)
    else
      attach(buf, language)
    end
  end,
})
