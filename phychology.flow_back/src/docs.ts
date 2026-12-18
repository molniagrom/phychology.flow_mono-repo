import { readFileSync } from 'node:fs'
import { Router } from 'express'
import swaggerUi from 'swagger-ui-express'

// Relative to the module, so both src/docs.ts and dist/docs.js load the same contract.
const document = JSON.parse(readFileSync(new URL('../docs/openapi.json', import.meta.url), 'utf8'))

export const docsRouter = Router()
docsRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  next()
})
docsRouter.get('/openapi.json', (_req, res) => res.json(document))
docsRouter.use('/', swaggerUi.serve, swaggerUi.setup(document, {
  customSiteTitle: 'phychology.flow API',
  swaggerOptions: {
    validatorUrl: null,
    withCredentials: true,
    persistAuthorization: false,
    supportedSubmitMethods: ['get', 'post'],
  },
}))
