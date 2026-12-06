vim.pack.add({ 'https://github.com/nvimdev/dashboard-nvim' })
local logo = [[
  ███╗   ██╗███████╗ ██████╗ ██╗   ██╗██╗███╗   ███╗
  ████╗  ██║██╔════╝██╔═══██╗██║   ██║██║████╗ ████║
  ██╔██╗ ██║█████╗  ██║   ██║██║   ██║██║██╔████╔██║
  ██║╚██╗██║██╔══╝  ██║   ██║╚██╗ ██╔╝██║██║╚██╔╝██║
  ██║ ╚████║███████╗╚██████╔╝ ╚████╔╝ ██║██║ ╚═╝ ██║
  ╚═╝  ╚═══╝╚══════╝ ╚═════╝   ╚═══╝  ╚═╝╚═╝     ╚═╝
]]

-- Add top and bottom padding to log
logo = string.rep('\n', 8) .. logo .. '\n\n'

local opts = {
  theme = 'doom',
  config = {
    header = vim.split(logo, '\n'),
    -- stylua: ignore
    center = {
      { action = "Telescope find_files", desc = " Find File",    icon = " ", key = "f" },
      { action = "ene | startinsert",    desc = " New File",     icon = " ", key = "n" },
      { action = "Telescope oldfiles",   desc = " Recent Files", icon = " ", key = "r" },
      { action = "Telescope live_grep",  desc = " Find Text",    icon = " ", key = "g" },
      { action = "qa",                   desc = " Quit",         icon = " ", key = "q" },
    },
  },
}

-- Add leading whitespace to button description so it's wider and looks
-- better.
for _, button in ipairs(opts.config.center) do
  button.desc = button.desc .. string.rep(' ', 43 - #button.desc)
  button.key_format = '  %s'
end

require('dashboard').setup(opts)
