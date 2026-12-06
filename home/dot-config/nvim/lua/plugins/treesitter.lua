-- Parser management plus Neovim's built-in Treesitter highlighting.
return {
  'nvim-treesitter/nvim-treesitter',
  branch = 'main',
  lazy = false,
  build = ':TSUpdate',
  config = function()
    local treesitter = require('nvim-treesitter')
    treesitter.setup({})
    vim.treesitter.language.register('json', 'jsonc')

    local parsers = {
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
      'regex', -- Noice command-line highlighting.
      'toml',
      'tsx',
      'typescript',
      'vim',
      'vimdoc',
      'yaml',
    }

    local function attach(buf)
      if not vim.api.nvim_buf_is_loaded(buf) then
        return
      end
      local language = vim.treesitter.language.get_lang(vim.bo[buf].filetype)
      if not language then
        return
      end
      -- Files without an installed parser keep Neovim's normal syntax/indent.
      local ok, available = pcall(vim.treesitter.language.add, language)
      if not ok or not available then
        return
      end
      vim.treesitter.start(buf, language)
      if vim.treesitter.query.get(language, 'indents') then
        vim.bo[buf].indentexpr = "v:lua.require'nvim-treesitter'.indentexpr()"
      end
    end

    vim.api.nvim_create_autocmd('FileType', {
      group = vim.api.nvim_create_augroup(
        'config-treesitter',
        { clear = true }
      ),
      callback = function(event)
        attach(event.buf)
      end,
    })

    -- Also attach buffers opened while a first-time installation was running.
    treesitter.install(parsers):await(vim.schedule_wrap(function(err, success)
      if err or success == false then
        vim.notify(
          'Treesitter parser installation failed; see :messages',
          vim.log.levels.ERROR
        )
        return
      end
      for _, buf in ipairs(vim.api.nvim_list_bufs()) do
        attach(buf)
      end
    end))
  end,
}
