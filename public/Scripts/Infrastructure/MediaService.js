(function (Root) {
  'use strict';

  const SafeImagePattern = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
  const MaxEncodedLength = 140000;
  const MaxMemCacheEntries = 60;

  class MediaService {
    constructor() {
      this.DbName = 'AbaloneMediaDb';
      this.StoreName = 'Images';
      this.DbPromise = null;
      this.MemCache = new Map();
    }

    IsSafeImageDataUrl(Value) {
      return typeof Value === 'string' && Value.length > 0 && Value.length <= 150000 && SafeImagePattern.test(Value);
    }

    CacheInMemory(Id, DataUrl) {
      if (!Id || !DataUrl) return;
      if (this.MemCache.has(Id)) this.MemCache.delete(Id);
      this.MemCache.set(Id, DataUrl);
      if (this.MemCache.size > MaxMemCacheEntries) {
        const Oldest = this.MemCache.keys().next().value;
        if (Oldest !== undefined) this.MemCache.delete(Oldest);
      }
    }

    OpenDb() {
      if (this.DbPromise) return this.DbPromise;
      if (typeof indexedDB === 'undefined') return Promise.resolve(null);

      this.DbPromise = new Promise((Resolve) => {
        try {
          const Req = indexedDB.open(this.DbName, 1);
          Req.onupgradeneeded = (Ev) => {
            const Db = Ev.target.result;
            if (!Db.objectStoreNames.contains(this.StoreName)) {
              const Store = Db.createObjectStore(this.StoreName, { keyPath: 'Id' });
              Store.createIndex('CreatedAt', 'CreatedAt', { unique: false });
            }
          };
          Req.onsuccess = () => Resolve(Req.result);
          Req.onerror = () => Resolve(null);
        } catch (_) {
          Resolve(null);
        }
      });
      return this.DbPromise;
    }

    async SaveImage(Id, DataUrl) {
      if (!Id || !this.IsSafeImageDataUrl(DataUrl)) return false;
      this.CacheInMemory(Id, DataUrl);

      const Db = await this.OpenDb();
      if (!Db) return false;

      return new Promise((Resolve) => {
        try {
          const Tx = Db.transaction(this.StoreName, 'readwrite');
          Tx.objectStore(this.StoreName).put({ Id, DataUrl, CreatedAt: Date.now() });
          Tx.oncomplete = () => {
            this.PruneOldImages(150);
            Resolve(true);
          };
          Tx.onerror = () => Resolve(false);
        } catch (_) {
          Resolve(false);
        }
      });
    }

    async GetImage(Id) {
      if (!Id) return null;
      if (this.MemCache.has(Id)) return this.MemCache.get(Id);

      const Db = await this.OpenDb();
      if (!Db) return null;

      return new Promise((Resolve) => {
        try {
          const Tx = Db.transaction(this.StoreName, 'readonly');
          const Req = Tx.objectStore(this.StoreName).get(Id);
          Req.onsuccess = () => {
            const Record = Req.result;
            if (Record && this.IsSafeImageDataUrl(Record.DataUrl)) {
              this.CacheInMemory(Id, Record.DataUrl);
              Resolve(Record.DataUrl);
            } else {
              Resolve(null);
            }
          };
          Req.onerror = () => Resolve(null);
        } catch (_) {
          Resolve(null);
        }
      });
    }

    async PruneOldImages(MaxCount = 150) {
      const Db = await this.OpenDb();
      if (!Db) return;

      try {
        const Tx = Db.transaction(this.StoreName, 'readwrite');
        const Store = Tx.objectStore(this.StoreName);
        const CountReq = Store.count();
        CountReq.onsuccess = () => {
          const Total = CountReq.result || 0;
          if (Total <= MaxCount) return;
          let ToDelete = Total - MaxCount;
          const Index = Store.index('CreatedAt');
          const CursorReq = Index.openCursor();
          CursorReq.onsuccess = (Ev) => {
            const Cursor = Ev.target.result;
            if (Cursor && ToDelete > 0) {
              Store.delete(Cursor.primaryKey);
              ToDelete--;
              Cursor.continue();
            }
          };
        };
      } catch (_) {}
    }

    EncodeCanvas(Img, MaxDim, Mime, Quality) {
      const Scale = Math.min(1, MaxDim / Math.max(Img.width, Img.height));
      const Width = Math.max(1, Math.round(Img.width * Scale));
      const Height = Math.max(1, Math.round(Img.height * Scale));
      const Canvas = document.createElement('canvas');
      Canvas.width = Width;
      Canvas.height = Height;
      const Ctx = Canvas.getContext('2d');
      Ctx.fillStyle = '#ffffff';
      Ctx.fillRect(0, 0, Width, Height);
      Ctx.drawImage(Img, 0, 0, Width, Height);
      return Canvas.toDataURL(Mime, Quality);
    }

    CompressChatImage(FileObj) {
      return new Promise((Resolve, Reject) => {
        if (!FileObj || !String(FileObj.type || '').startsWith('image/') || FileObj.size > 15 * 1024 * 1024) {
          Reject(new Error('Invalid image file'));
          return;
        }

        const Reader = new FileReader();
        Reader.onload = () => {
          const Img = new Image();
          Img.onload = () => {
            const ProbeWebp = this.EncodeCanvas(Img, 64, 'image/webp', 0.7);
            const Mime = ProbeWebp.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg';

            const Attempts = [
              [640, 0.76],
              [640, 0.62],
              [640, 0.48],
              [480, 0.55],
              [360, 0.5]
            ];

            for (const [MaxDim, Quality] of Attempts) {
              const Result = this.EncodeCanvas(Img, MaxDim, Mime, Quality);
              if (Result.length <= MaxEncodedLength && this.IsSafeImageDataUrl(Result)) {
                Resolve(Result);
                return;
              }
            }
            Reject(new Error('Image compression limit exceeded'));
          };
          Img.onerror = () => Reject(new Error('Image decode failed'));
          Img.src = Reader.result;
        };
        Reader.onerror = () => Reject(new Error('File read failed'));
        Reader.readAsDataURL(FileObj);
      });
    }
  }

  Root.MediaService = MediaService;
})(typeof self !== 'undefined' ? self : this);
