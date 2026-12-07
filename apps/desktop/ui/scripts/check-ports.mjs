import net from 'node:net'

const hosts = ['127.0.0.1', 'localhost']
const ports = uniquePorts([
  Number.parseInt(process.env.WALUNA_API_PORT || '8080', 10),
  3000,
  5173,
  1420,
  ...range(8080, 8090),
])

const rows = []
for (const port of ports) {
  for (const host of hosts) {
    const result = await checkPort(host, port)
    rows.push({
      host,
      port,
      url: `http://${host}:${port}`,
      status: result.free ? 'free' : 'busy',
      reason: result.reason || '',
    })
  }
}

console.table(rows)

const api = rows.find((row) => row.host === '127.0.0.1' && row.port >= 8080 && row.status === 'free')
const vite = rows.find((row) => row.host === '127.0.0.1' && row.port === 3000)

console.log('')
console.log(`Suggested API URL: ${api?.url || 'none free in 8080-8090'}`)
console.log(`Vite dev URL: http://127.0.0.1:3000 is ${vite?.status || 'unknown'}`)

function range(start, end) {
  const values = []
  for (let value = start; value <= end; value += 1) {
    values.push(value)
  }
  return values
}

function uniquePorts(values) {
  return [...new Set(values.filter((value) => Number.isInteger(value) && value > 0 && value < 65536))].sort(
    (a, b) => a - b,
  )
}

function checkPort(host, port) {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.once('error', (error) => {
      resolve({ free: false, reason: error.code || error.message })
    })
    server.once('listening', () => {
      server.close(() => resolve({ free: true }))
    })
    server.listen({ host, port, exclusive: true })
  })
}
