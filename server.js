const express = require('express');
const multer = require('multer');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// ✅ Supabase Setup — apne keys yahan daalo
const SUPABASE_URL = process.env.SUPABASE_URL || 'YOUR_SUPABASE_URL';
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || 'YOUR_SUPABASE_ANON_KEY';
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// Middleware
app.use(cors());
app.use(express.json());

// Multer — files memory mein temporarily store hoti hain
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 500 * 1024 * 1024 }, // 500 MB max
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/vnd.android.package-archive' ||
        file.originalname.endsWith('.apk')) {
      cb(null, true);
    } else {
      cb(new Error('Sirf .apk files allowed hain!'));
    }
  }
});

// ==========================================
// API: APK Upload
// ==========================================
app.post('/api/upload', upload.single('apkFile'), async (req, res) => {
  try {
    const { appName, developerName, category, description, version, email } = req.body;
    const file = req.file;

    if (!file) return res.status(400).json({ error: 'APK file nahi mila!' });
    if (!appName || !developerName) return res.status(400).json({ error: 'App name aur developer name required hai!' });

    // File name banao unique
    const fileName = `${Date.now()}-${appName.replace(/\s+/g, '_')}.apk`;

    // Supabase Storage mein upload karo
    const { data: storageData, error: storageError } = await supabase
      .storage
      .from('apk-files')
      .upload(fileName, file.buffer, {
        contentType: 'application/vnd.android.package-archive',
        upsert: false
      });

    if (storageError) {
      console.error('Storage Error:', storageError);
      return res.status(500).json({ error: 'File upload failed: ' + storageError.message });
    }

    // Public URL lo
    const { data: urlData } = supabase
      .storage
      .from('apk-files')
      .getPublicUrl(fileName);

    const publicUrl = urlData.publicUrl;

    // Database mein save karo
    const { data: dbData, error: dbError } = await supabase
      .from('apps')
      .insert([{
        app_name: appName,
        developer_name: developerName,
        category: category || 'Other',
        description: description || '',
        version: version || '1.0',
        email: email || '',
        file_url: publicUrl,
        file_name: fileName,
        file_size: file.size,
        downloads: 0,
        created_at: new Date().toISOString()
      }])
      .select();

    if (dbError) {
      console.error('DB Error:', dbError);
      return res.status(500).json({ error: 'Database save failed: ' + dbError.message });
    }

    res.json({
      success: true,
      message: 'App successfully upload ho gaya! 🎉',
      app: dbData[0]
    });

  } catch (err) {
    console.error('Server Error:', err);
    res.status(500).json({ error: err.message || 'Server error aaya!' });
  }
});

// ==========================================
// API: Sab Apps List karo
// ==========================================
app.get('/api/apps', async (req, res) => {
  try {
    const { category, search } = req.query;

    let query = supabase
      .from('apps')
      .select('*')
      .order('created_at', { ascending: false });

    if (category && category !== 'All') {
      query = query.eq('category', category);
    }

    if (search) {
      query = query.ilike('app_name', `%${search}%`);
    }

    const { data, error } = await query;

    if (error) return res.status(500).json({ error: error.message });

    res.json({ success: true, apps: data });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// API: Single App Details
// ==========================================
app.get('/api/apps/:id', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('apps')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (error) return res.status(404).json({ error: 'App nahi mila!' });

    res.json({ success: true, app: data });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// API: Download Count Badhao
// ==========================================
app.post('/api/apps/:id/download', async (req, res) => {
  try {
    // Pehle current count lo
    const { data: appData } = await supabase
      .from('apps')
      .select('downloads')
      .eq('id', req.params.id)
      .single();

    // Count update karo
    const { data, error } = await supabase
      .from('apps')
      .update({ downloads: (appData?.downloads || 0) + 1 })
      .eq('id', req.params.id)
      .select();

    if (error) return res.status(500).json({ error: error.message });

    res.json({ success: true, downloads: data[0].downloads });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// Health Check
// ==========================================
app.get('/', (req, res) => {
  res.json({ 
    status: '✅ APK.HUB Server chal raha hai!',
    version: '1.0.0',
    endpoints: {
      upload: 'POST /api/upload',
      listApps: 'GET /api/apps',
      getApp: 'GET /api/apps/:id',
      downloadCount: 'POST /api/apps/:id/download'
    }
  });
});

app.listen(PORT, () => {
  console.log(`🚀 APK.HUB Server chal raha hai port ${PORT} pe!`);
});
