import { createVuetify } from 'vuetify'
import {
  VApp, VAvatar, VBtn, VCard, VDialog, VDivider, VIcon, VList, VListItem, VMenu,
  VProgressLinear, VSnackbar, VSpacer, VTextField, VToolbar,
} from 'vuetify/components'
import 'vuetify/styles'
import { aliases, mdi } from 'vuetify/iconsets/mdi-svg'

export default createVuetify({
  components: {
    VApp, VAvatar, VBtn, VCard, VDialog, VDivider, VIcon, VList, VListItem, VMenu,
    VProgressLinear, VSnackbar, VSpacer, VTextField, VToolbar,
  },
  icons: {
    defaultSet: 'mdi',
    aliases,
    sets: { mdi },
  },
  defaults: { VBtn: { rounded: 'lg' } },
  theme: {
    defaultTheme: 'light',
    themes: {
      light: {
        dark: false,
        colors: {
          primary: '#cf5000',
          background: '#f5f6f8',
          surface: '#ffffff',
          'on-surface': '#20242b',
          'on-primary': '#ffffff',
          secondary: '#526989',
          success: '#247950',
          error: '#ba3340',
          'on-background': '#20242b',
        },
      },
      dark: {
        dark: true,
        colors: {
          primary: '#ffab70',
          background: '#14171c',
          surface: '#22262e',
          'on-primary': '#482300',
          secondary: '#a8c4ef',
          success: '#81d7a8',
          error: '#ffb4b2',
          'on-surface': '#e6e9ef',
          'on-background': '#e6e9ef',
        },
      },
    },
  },
})
