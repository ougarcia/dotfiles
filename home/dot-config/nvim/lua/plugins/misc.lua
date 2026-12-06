return {
  'nvim-tree/nvim-web-devicons',
  -- Detect tabstop and shiftwidth automatically
  'tpope/vim-sleuth',
  -- Comment with Neovim's built-in gc/gcc mappings.
  -- git  signs in gutter, also utilities for managing changes
  { 'lewis6991/gitsigns.nvim', opts = {} },
  {
    'folke/todo-comments.nvim',
    dependencies = { 'nvim-lua/plenary.nvim' },
    opts = { signs = false },
  },
}
