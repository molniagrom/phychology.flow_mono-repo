export function auditCleanupConfig(environment: unknown, connectionString: unknown) {
  if (typeof connectionString !== 'string' || !['development', 'test'].includes(String(environment))) {
    throw new Error('Invalid cleanup configuration')
  }
  const expected = environment === 'test'
    ? { database: 'phychology_flow_test', username: 'flow_test_app' }
    : { database: 'phychology_flow_dev', username: 'flow_app' }
  const url = new URL(connectionString)
  if (!['postgres:', 'postgresql:'].includes(url.protocol)
    || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || (url.port !== '' && url.port !== '5432')
    || url.search !== '' || url.hash !== ''
    || url.username !== expected.username || url.pathname !== '/' + expected.database) {
    throw new Error('Cleanup target is not an approved local learning database')
  }
  // Do not allow an omitted port to inherit a different PGPORT from the shell.
  url.port = '5432'
  return { connectionString: url.toString(), ...expected }
}
