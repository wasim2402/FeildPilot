const px = (n) => `${n}px`;

/** Everything is in px, not rem: the toolbar lives inside pages that change the root font size. */
export default {
  content: ['./src/**/*.{ts,tsx,html}'],
  darkMode: ['class', '.dark'],
  theme: {
    spacing: Object.fromEntries([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 12, 16, 20, 24].map((n) => [n, px(n * 4)])),
    fontSize: { xs: ['12px', '16px'], sm: ['13px', '18px'], base: ['14px', '20px'], lg: ['17px', '24px'], xl: ['22px', '28px'] },
    borderRadius: { none: '0', sm: '4px', DEFAULT: '6px', md: '8px', lg: '10px', xl: '12px', full: '9999px' },
    fontFamily: {
      sans: ['"Segoe UI Variable Text"', '"Segoe UI"', 'system-ui', '"Nirmala UI"', 'sans-serif'],
      mono: ['"Cascadia Code"', 'Consolas', 'monospace'],
    },
    extend: {
      colors: {
        brand: { 50: '#ecf7f5', 100: '#d0ebe6', 300: '#7cc6bb', 400: '#46a99b', 600: '#13766a', 700: '#0f5f56', 900: '#0d3f3a' },
      },
      boxShadow: { float: '0 1px 2px rgb(0 0 0 / .06), 0 8px 24px -6px rgb(0 0 0 / .18)' },
      keyframes: { rise: { from: { opacity: '0', transform: 'translateY(6px)' }, to: { opacity: '1', transform: 'none' } } },
      animation: { rise: 'rise .16s ease-out' },
    },
  },
};
