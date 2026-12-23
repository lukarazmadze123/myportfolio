import { chromium } from 'playwright'

/**
 * The Chrome that is installed on this computer, for the scripts that photograph and check the site.
 * Headless browsers draw WebGL with the processor unless they are told to use the graphics card.
 */
export const openBrowser = () =>
  chromium.launch({
    channel: 'chrome',
    args: ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []), '--hide-scrollbars'],
  })
