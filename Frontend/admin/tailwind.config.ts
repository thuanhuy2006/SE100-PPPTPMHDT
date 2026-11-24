import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    './src/lib/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        // Brand & Neutrals from DESIGN.md
        primary: '#181d26',
        'primary-active': '#0d1218',
        ink: '#181d26',
        body: '#333840',
        muted: '#41454d',
        subtle: '#5f6670',
        hairline: '#dddddd',
        'border-strong': '#9297a0',

        // Surfaces
        canvas: '#ffffff',
        'surface-soft': '#f8fafc',
        'surface-strong': '#e0e2e6',
        'surface-dark': '#181d26',
        'surface-dark-elevated': '#232834',
        'on-primary': '#ffffff',
        'on-dark': '#ffffff',
        'on-dark-muted': '#a9afb9',

        // Links & Focus
        link: '#1b61c9',
        'link-active': '#1a3866',
        'info-border': '#458fff',
        'info-bg': '#e8effc',

        // Semantics (Status Badges & Alerts)
        info: '#254fad',
        success: '#006400',
        'success-border': '#39bf45',
        'success-bg': '#e6f2e6',
        warning: '#6b4a00',
        'warning-border': '#d9a441',
        'warning-bg': '#fbf1d9',
        attention: '#8a3a0a',
        'attention-border': '#fcab79',
        'attention-bg': '#fee9dc',
        danger: '#aa2d00',
        'danger-border': '#e29a82',
        'danger-bg': '#fbe9e3',
      },
      borderRadius: {
        xs: '2px',
        sm: '6px',
        md: '10px',
        lg: '12px',
        full: '9999px',
      },
      spacing: {
        xxs: '4px',
        xs: '8px',
        sm: '12px',
        md: '16px',
        lg: '24px',
        xl: '32px',
        xxl: '48px',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        hairline: '0 0 0 1px #dddddd',
        subtle: '0 1px 3px 0 rgba(24, 29, 38, 0.05)',
        overlay: '0 8px 24px rgba(24, 29, 38, 0.12)',
      },
    },
  },
  plugins: [],
};

export default config;
