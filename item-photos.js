const { createHash } = require('node:crypto');
const { ObjectId, Binary } = require('mongodb');
const { fail } = require('./categories');
const { validId } = require('./storage');
const MAX_PHOTO_BYTES = 72 * 1024;

function parsePhoto(value) {
  if (value === null) return null;
  if (!value || value.mimeType !== 'image/jpeg' || typeof value.data !== 'string' || value.data.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value.data)) {
    throw fail(400, 'Choose a valid item photo using the photo control (JPEG, up to 72 KB after resizing).');
  }
  const bytes = Buffer.from(value.data, 'base64');
  if (!bytes.length || bytes.length > MAX_PHOTO_BYTES || bytes.toString('base64') !== value.data || bytes[0] !== 255 || bytes[1] !== 216 || bytes[bytes.length-2] !== 255 || bytes[bytes.length-1] !== 217) throw fail(400, 'The item photo could not be read. Choose another photo.');
  // Read JPEG dimensions before storing. Images are normalized by the browser;
  // never accept arbitrary remote URLs, SVG, or unbounded original uploads.
  let dimensions;
  for (let offset = 2; offset + 4 < bytes.length;) {
    if (bytes[offset++] !== 255) break;
    while (bytes[offset] === 255) offset++;
    const marker = bytes[offset++];
    if (marker === 218 || marker === 217) break;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) break;
    if ([192,193,194].includes(marker) && length >= 8) {
      dimensions = { height: bytes.readUInt16BE(offset+3), width: bytes.readUInt16BE(offset+5) }; break;
    }
    offset += length;
  }
  if (!dimensions || !dimensions.width || !dimensions.height || dimensions.width > 1024 || dimensions.height > 1024) throw fail(400, 'The item photo needs resizing. Choose it again using the photo control.');
  return { data: bytes, version: createHash('sha256').update(bytes).digest('hex'), ...dimensions };
}
function withPhoto(record) {
  return { ...record, photoUrl: record.photoVersion ? '/api/item-photos/'+record._id+'?v='+record.photoVersion : null };
}
async function writePhoto(database, session, ownerId, photo) {
  if (photo === null) { await database.collection('item_photos').deleteOne({ _id: ownerId }, { session }); return null; }
  await database.collection('item_photos').updateOne({ _id: ownerId }, { $set: { data: Buffer.isBuffer(photo.data) ? new Binary(photo.data) : photo.data, version: photo.version, width: photo.width, height: photo.height } }, { session, upsert: true });
  return photo.version;
}
async function shoppingPhoto(database, session, item, photo) {
  const target = item.ingredientId && await database.collection('ingredients').findOne({ _id: item.ingredientId }, { session });
  if (target) {
    const photoVersion = await writePhoto(database,session,target._id,photo);
    await database.collection('ingredients').updateOne({ _id: target._id }, { $set: { photoVersion } }, { session });
    return {}; // A confirmed inventory identity owns the photo shared by its plans.
  }
  return { photoVersion: await writePhoto(database,session,item._id,photo) };
}
async function inheritPhoto(database,session,source,target) {
  if (target.photoVersion || !source.photoVersion) return target;
  const photo = await database.collection('item_photos').findOne({ _id: source._id, version: source.photoVersion }, { session });
  if (!photo) return target;
  await writePhoto(database,session,target._id,photo);
  return database.collection('ingredients').findOneAndUpdate({ _id: target._id }, { $set: { photoVersion: photo.version } }, { session, returnDocument: 'after' });
}
function photoRoute(getDatabase) {
  return async(req,res,next) => {
    try {
      if (!validId(req.params.photoId) || typeof req.query.v !== 'string' || !/^[a-f0-9]{64}$/.test(req.query.v)) throw fail(404,'Item photo not found.');
      const image = await (await getDatabase()).collection('item_photos').findOne({ _id: new ObjectId(req.params.photoId), version: req.query.v });
      if (!image) throw fail(404,'Item photo not found.');
      const bytes = Buffer.isBuffer(image.data) ? image.data : Buffer.from(image.data.buffer);
      res.set({ 'Content-Type':'image/jpeg', 'X-Content-Type-Options':'nosniff', 'Cache-Control':'public, max-age=86400, immutable', 'Content-Security-Policy':"default-src 'none'" }).send(bytes);
    } catch(error) { next(error); }
  };
}
module.exports = { MAX_PHOTO_BYTES, parsePhoto, withPhoto, writePhoto, shoppingPhoto, inheritPhoto, photoRoute };
