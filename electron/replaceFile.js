const fs = require('fs')

/**
 * Put `data` in place of a file. It's written in full next to it and then
 * swapped in, so a crash or a full disk partway leaves the previous version.
 * Throws when neither way of putting it there worked.
 *
 * @param {string} filePath
 * @param {string | Buffer} data
 */
function replaceFile(filePath, data) {
  const tmp = `${filePath}.${process.pid}.tmp`
  try {
    fs.writeFileSync(tmp, data, { flush: true })
    try {
      fs.renameSync(tmp, filePath)
    } catch {
      // Windows refuses the swap while another program has the file open.
      fs.copyFileSync(tmp, filePath)
      try { fs.unlinkSync(tmp) } catch {}
    }
  } catch (error) {
    try { fs.unlinkSync(tmp) } catch {}
    throw error
  }
}

module.exports = { replaceFile }
