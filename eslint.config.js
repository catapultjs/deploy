import { configApp } from '@adonisjs/eslint-config'
import oracles from '@tanstack/eslint-plugin-oracles'

export default [
  ...configApp(),
  { ignores: ['examples/**'] },
  oracles.configs.recommended,
  oracles.configs.production,
]
