const express = require("express");
const cors = require("cors");
const bcrypt = require("bcrypt");
const admin = require("./db/FirebaseConfig.js").firebaseAdmin;
const multer = require('multer'); // Changed from import to require

const app = express();
const port = 2006;

// Middlewares
app.use(cors());
app.use(express.json());

// Firebase setup
const firestore = admin.firestore();
const realtimeDatabase = admin.database();

/* -------------------- SIGNUP API -------------------- */
app.post("/signup", async (req, res) => {
  try {
    const {
      name,
      phone,
      email,
      dob,
      gender,
      location,
      password,
      confirmPassword
    } = req.body;

    // 🔐 Password required
    if (!password) {
      return res.status(400).json({
        success: false,
        message: "Password is required"
      });
    }

    // ✅ Confirm password match check (backend security)
    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Passwords do not match"
      });
    }

    // 🔎 Check if email exists (if provided)
    if (email) {
      const snapshot = await realtimeDatabase
        .ref("users")
        .orderByChild("email")
        .equalTo(email)
        .once("value");

      if (snapshot.exists()) {
        return res.status(400).json({
          success: false,
          message: "Email already registered"
        });
      }
    }

    // 🔐 Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // ➕ Create user
    const newUserRef = realtimeDatabase.ref("users").push();

    await newUserRef.set({
      userId: newUserRef.key,
      name,
      phone,
      email: email || null,
      dob,
      gender,
      location,
      password: hashedPassword,
      createdAt: new Date().toISOString()
    });

    res.status(201).json({
      success: true,
      message: "User registered successfully"
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "Server Error"
    });
  }
});

/* -------------------- login API -------------------- */
app.get("/login", async (req, res) => {
  try {
    const { phone, password } = req.query;

    if (!phone || !password) {
      return res.status(400).json({
        success: false,
        message: "Phone and Password required"
      });
    }

    const snapshot = await realtimeDatabase
      .ref("users")
      .orderByChild("phone")
      .equalTo(phone)
      .once("value");

    if (!snapshot.exists()) {
      return res.status(400).json({
        success: false,
        message: "User not found"
      });
    }

    let userId;
    let userData;
    snapshot.forEach((child) => {
      userId = child.key;
      userData = child.val();
    });

    const isMatch = await bcrypt.compare(password, userData.password);

    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: "Invalid password"
      });
    }

    // Remove password from response
    delete userData.password;

    res.status(200).json({
      success: true,
      message: "Login successful",
      user: {
        userId: userId,  // ✅ Add this line to include userId
        ...userData
      }
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
});

/* ---------------- ADMIN LOGIN ---------------- */
app.get("/adminlogin", async (req, res) => {
  try {
    const snapshot = await realtimeDatabase
      .ref("adminlogin")
      .once("value");

    if (!snapshot.exists()) {
      return res.json({
        success: false,
        message: "Admin not found"
      });
    }

    const adminData = snapshot.val();

    res.json({
      success: true,
      data: adminData
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
});

// Configure multer for memory storage
const storage = multer.memoryStorage();
const upload = multer({ 
  storage: storage,
  limits: { fileSize: 25 * 1024 * 1024 }, // 5MB limit
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only JPEG, PNG and WEBP are allowed.'));
    }
  }
});

// Helper function to convert buffer to base64
const bufferToBase64 = (buffer, mimetype) => {
  return `data:${mimetype};base64,${buffer.toString('base64')}`;
};

// Helper function to sanitize phone
const sanitizePhone = (phone) => {
  return phone.replace(/\D/g, ''); // Remove non-digits
};

// Helper function to generate slug
const generateSlug = (name, city, pgId) => {
  const nameSlug = name
    .toLowerCase()
    .replace(/[^\w\s]/g, '')
    .replace(/\s+/g, '-')
    .substring(0, 50);
  const citySlug = city.toLowerCase().replace(/\s+/g, '-');
  return `${nameSlug}-${citySlug}-${pgId.substring(0, 8)}`;
};

/* -------------------- ADD PG API (Updated - No Separate Collections) -------------------- */
app.post('/add-pg', upload.array('photos', 8), async (req, res) => {
  try {
    console.log('📥 Received add-pg request');
    console.log('Body:', req.body);
    console.log('Files:', req.files ? req.files.length : 0);

    // 1. Get phone number from request (sent from frontend localStorage)
    const { phoneNumber } = req.body;
    
    if (!phoneNumber) {
      console.log('❌ Missing phone number');
      return res.status(400).json({ 
        success: false, 
        error: 'Phone number is required. Please log in again.' 
      });
    }

    console.log('🔍 Looking up PG owner with phone:', phoneNumber);

    // 2. Find PG owner by phone number in Realtime Database
    const pgOwnersRef = realtimeDatabase.ref('pgowners');
    const snapshot = await pgOwnersRef.orderByChild('phone').equalTo(phoneNumber).once('value');
    
    let pgOwnerId = null;
    let pgOwnerData = null;
    
    if (snapshot.exists()) {
      // Get the first matching owner (phone should be unique)
      const owners = snapshot.val();
      pgOwnerId = Object.keys(owners)[0];
      pgOwnerData = owners[pgOwnerId];
      console.log('✅ Found PG owner:', pgOwnerId);
    } else {
      console.log('❌ No PG owner found with phone:', phoneNumber);
      return res.status(404).json({ 
        success: false, 
        error: 'PG owner not found. Please register as a PG owner first.' 
      });
    }

    // 3. Parse PG data from request body
    const {
      name,
      city,
      area,
      rent,
      map,
      rules,
      contact,
      description,
      pgType = 'Mixed',
      food = 'Veg',
      facilities
    } = req.body;

    console.log('Parsed data:', { name, city, rent, contact });
    console.log('Description received:', description);
    console.log('Rules received:', rules);
    console.log('Facilities received:', facilities);

    // 4. Validate required fields
    if (!name) {
      console.log('❌ Missing name');
      return res.status(400).json({ 
        success: false, 
        error: 'PG name is required.' 
      });
    }
    
    if (!city) {
      console.log('❌ Missing city');
      return res.status(400).json({ 
        success: false, 
        error: 'City is required.' 
      });
    }
    
    if (!rent) {
      console.log('❌ Missing rent');
      return res.status(400).json({ 
        success: false, 
        error: 'Rent amount is required.' 
      });
    }
    
    if (!contact) {
      console.log('❌ Missing contact');
      return res.status(400).json({ 
        success: false, 
        error: 'Contact number is required.' 
      });
    }

    // 5. Validate rent is a number
    const rentAmount = parseFloat(rent);
    if (isNaN(rentAmount) || rentAmount <= 0) {
      console.log('❌ Invalid rent:', rent);
      return res.status(400).json({ 
        success: false, 
        error: 'Please enter a valid rent amount.' 
      });
    }

    // 6. Sanitize contact number
    const sanitizedContact = sanitizePhone(contact);
    if (sanitizedContact.length < 10) {
      console.log('❌ Invalid contact:', contact);
      return res.status(400).json({ 
        success: false, 
        error: 'Please enter a valid contact number (minimum 10 digits).' 
      });
    }

    // 7. Parse facilities - IMPROVED PARSING
    let facilitiesArray = [];
    if (facilities) {
      console.log('Raw facilities value:', facilities);
      console.log('Type of facilities:', typeof facilities);
      
      if (typeof facilities === 'string') {
        try {
          // Try to parse as JSON first
          facilitiesArray = JSON.parse(facilities);
          console.log('Parsed facilities from JSON:', facilitiesArray);
        } catch (e) {
          // If JSON parse fails, try splitting by comma
          facilitiesArray = facilities.split(',').map(f => f.trim()).filter(f => f);
          console.log('Parsed facilities from comma split:', facilitiesArray);
        }
      } else if (Array.isArray(facilities)) {
        facilitiesArray = facilities;
        console.log('Facilities is array:', facilitiesArray);
      }
    }
    
    // Ensure facilitiesArray is always an array
    if (!Array.isArray(facilitiesArray)) {
      facilitiesArray = [];
    }
    
    console.log('Final facilities array:', facilitiesArray);

    // 8. Handle description - ensure it's properly stored
    const finalDescription = description?.trim() || '';
    console.log('Final description:', finalDescription);
    
    // 9. Handle rules - ensure it's properly stored
    const finalRules = rules?.trim() || '';
    console.log('Final rules:', finalRules);

    const timestamp = new Date().toISOString();
    
    // FORCE STATUS TO 'pending' - THIS WILL BE UPDATED BY ADMIN LATER
    const status = 'pending';
    console.log('📌 PG Status set to:', status, '(awaiting admin approval)');
    
    // 10. Create new PG reference under the specific pgowner
    const newPGRef = realtimeDatabase.ref(`pgowners/${pgOwnerId}/pgs`).push();
    const pgId = newPGRef.key;
    
    console.log('✅ Created PG ID:', pgId);
    console.log('📁 Storing under pgowner:', pgOwnerId);
    
    // 11. Reference for PG images in Firestore
    const pgImagesRef = firestore.collection('pg_images').doc(pgId);

    // 12. STORE IMAGES IN FIRESTORE (Base64)
    const imageRefs = [];
    if (req.files && req.files.length > 0) {
      console.log(`📸 Processing ${req.files.length} images`);
      
      const imagePromises = req.files.map(async (file, index) => {
        try {
          const base64Image = bufferToBase64(file.buffer, file.mimetype);
          
          const imageDocRef = await firestore.collection('pg_images').add({
            pgId: pgId,
            pgOwnerId: pgOwnerId,
            index: index,
            imageData: base64Image,
            imageMetadata: {
              originalName: file.originalname,
              size: file.size,
              mimetype: file.mimetype,
              uploadedAt: timestamp
            },
            createdAt: admin.firestore.FieldValue.serverTimestamp()
          });
          
          console.log(`✅ Image ${index + 1} stored with ID:`, imageDocRef.id);
          
          return {
            firestoreId: imageDocRef.id,
            index: index,
            fileName: file.originalname,
            url: `data:${file.mimetype};base64,${base64Image.substring(0, 50)}...` // Preview for logs
          };
        } catch (imageError) {
          console.error(`❌ Error storing image ${index}:`, imageError);
          throw imageError;
        }
      });
      
      const imageResults = await Promise.all(imagePromises);
      imageRefs.push(...imageResults);
      
      // Store image IDs in a master document for easy retrieval
      await pgImagesRef.set({
        pgId: pgId,
        pgOwnerId: pgOwnerId,
        totalImages: imageRefs.length,
        imageIds: imageRefs.map(ref => ref.firestoreId),
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      }, { merge: true });
      
      console.log(`✅ Stored ${imageRefs.length} image references in master document`);
    }

    // 13. Generate slug for SEO-friendly URLs
    const generateSlug = (name, city, id) => {
      return `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${city.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${id.substring(0, 8)}`
        .replace(/^-+|-+$/g, '');
    };

    // 14. STORE ALL PG DATA IN REALTIME DATABASE UNDER PGOWNER (Single Location)
    const pgData = {
      // Core PG Information
      pgId,
      pgOwnerId: pgOwnerId,
      name: name.trim(),
      city: city.trim(),
      area: area?.trim() || '',
      rent: rentAmount,
      mapLink: map?.trim() || '',
      rules: finalRules, // ✅ Fixed: Store rules properly
      contact: sanitizedContact,
      description: finalDescription, // ✅ Fixed: Store description properly
      pgType,
      food,
      facilities: facilitiesArray, // ✅ Fixed: Store facilities array properly
      
      // Images - Store complete image references
      images: {
        total: imageRefs.length,
        hasImages: imageRefs.length > 0,
        refs: imageRefs.map(ref => ({
          id: ref.firestoreId,
          index: ref.index,
          fileName: ref.fileName
        }))
      },
      
      // SEO
      slug: generateSlug(name, city, pgId),
      
      // Timestamps
      createdAt: timestamp,
      updatedAt: timestamp,
      
      // Status Fields - forced to pending
      status: status,
      approvalStatus: status,
      isActive: false,
      isVerified: false,
      approvedAt: null,
      approvedBy: null,
      rejectionReason: null,
      
      // Tracking Fields
      views: 0,
      uniqueViews: 0,
      inquiries: 0,
      savedCount: 0,
      shareCount: 0,
      
      // Contact Statistics
      contactViews: 0,
      whatsappClicks: 0,
      callClicks: 0,
      
      // Review Statistics
      averageRating: 0,
      totalReviews: 0,
      fiveStarReviews: 0,
      fourStarReviews: 0,
      threeStarReviews: 0,
      twoStarReviews: 0,
      oneStarReviews: 0,
      
      // Availability
      availability: 'available',
      totalRooms: 0,
      availableRooms: 0,
      
      // Location Details (for better search)
      location: {
        city: city.trim().toLowerCase(),
        area: area?.trim().toLowerCase() || '',
        coordinates: null,
        pincode: null
      },
      
      // Features (expanded)
      features: {
        food: food === 'Both' ? ['Veg', 'Non-Veg'] : [food],
        pgType: pgType,
        facilities: facilitiesArray, // ✅ Fixed: Include facilities in features
        acAvailable: facilitiesArray.includes('AC'),
        wifiAvailable: facilitiesArray.includes('WiFi'),
        parkingAvailable: facilitiesArray.includes('Parking'),
        attachedBath: facilitiesArray.includes('Attached Bath'),
        powerBackup: facilitiesArray.includes('Power Backup'),
        cctv: facilitiesArray.includes('CCTV'),
        laundry: facilitiesArray.includes('Laundry')
      },
      
      // Owner Details (stored directly in PG for easy access)
      owner: {
        id: pgOwnerId,
        fullName: pgOwnerData.fullName || '',
        firstName: pgOwnerData.firstName || '',
        lastName: pgOwnerData.lastName || '',
        email: pgOwnerData.email || '',
        phone: pgOwnerData.phone || '',
        alternatePhone: pgOwnerData.alternatePhone || '',
        address: pgOwnerData.address || '',
        district: pgOwnerData.district || '',
        state: pgOwnerData.state || '',
        pincode: pgOwnerData.pincode || '',
        ownerType: pgOwnerData.ownerType || 'individual'
      },
      
      // Meta Information
      meta: {
        searchKeywords: `${name} ${city} ${area} ${pgType} ${finalDescription}`.toLowerCase(),
        tags: [
          city.toLowerCase(), 
          area.toLowerCase(), 
          pgType.toLowerCase(), 
          food.toLowerCase(),
          ...facilitiesArray.map(f => f.toLowerCase())
        ],
        popularityScore: 0,
        relevanceScore: 0
      },
      
      // Admin Info
      adminNotes: null,
      lastReviewedBy: null,
      lastReviewedAt: null,
      
      // Flags
      isDeleted: false,
      isFeatured: false,
      isSponsored: false,
      isBlocked: false,
      blockedReason: null,
      reportedCount: 0,
      
      // Version
      version: '1.0'
    };

    console.log('💾 Saving all PG data to Realtime DB under pgowner');
    console.log('Data being saved - Description:', pgData.description);
    console.log('Data being saved - Rules:', pgData.rules);
    console.log('Data being saved - Facilities:', pgData.facilities);
    
    await newPGRef.set(pgData);
    console.log('✅ PG data saved successfully with ID:', pgId);

    // 15. Update the pgowner document with PG summary (without creating separate collections)
    try {
      const pgOwnerDocRef = realtimeDatabase.ref(`pgowners/${pgOwnerId}`);
      const pgOwnerSnapshot = await pgOwnerDocRef.once('value');
      const currentOwnerData = pgOwnerSnapshot.val() || {};
      
      // Initialize pgs as an object if it doesn't exist
      let ownerPgs = currentOwnerData.pgs || {};
      
      // Handle case where pgs might be an array (for backward compatibility)
      if (Array.isArray(ownerPgs)) {
        console.log('Converting array to object');
        const arrayToObject = {};
        ownerPgs.forEach((pg, index) => {
          if (pg && pg.pgId) {
            arrayToObject[pg.pgId] = pg;
          } else {
            arrayToObject[`pg_${index}`] = pg;
          }
        });
        ownerPgs = arrayToObject;
      }
      
      // Add PG reference (minimal data for owner's PG list)
      ownerPgs[pgId] = {
        pgId: pgId,
        name: name.trim(),
        city: city.trim(),
        area: area?.trim() || '',
        rent: rentAmount,
        description: finalDescription.substring(0, 100), // Store preview
        rules: finalRules.substring(0, 100), // Store preview
        facilities: facilitiesArray.slice(0, 5), // Store first 5 facilities
        addedAt: timestamp,
        status: status,
        approvalStatus: status,
        hasImages: imageRefs.length > 0,
        imageCount: imageRefs.length,
        pgType: pgType,
        food: food,
        slug: generateSlug(name, city, pgId)
      };
      
      // Count PGs by status
      const allPGs = Object.values(ownerPgs);
      const pendingCount = allPGs.filter(pg => pg.status === 'pending').length;
      const approvedCount = allPGs.filter(pg => pg.status === 'approved' || pg.status === 'active').length;
      const rejectedCount = allPGs.filter(pg => pg.status === 'rejected').length;
      
      // Update owner document with PG summary
      await pgOwnerDocRef.update({
        pgs: ownerPgs,
        totalPGs: Object.keys(ownerPgs).length,
        pendingPGs: pendingCount,
        approvedPGs: approvedCount,
        rejectedPGs: rejectedCount,
        updatedAt: timestamp,
        lastPGAdded: timestamp,
        lastPGName: name.trim(),
        lastPGStatus: status
      });
      
      console.log('✅ Owner updated with new PG. Total PGs:', Object.keys(ownerPgs).length);
      
    } catch (ownerUpdateError) {
      console.error('❌ Error updating owner document:', ownerUpdateError);
      // Don't throw error here, as the PG was already saved successfully
    }

    console.log('🎉 PG added successfully under owner:', pgOwnerId);
    console.log('⏳ Status:', status, '- Awaiting admin approval');
    console.log('📸 Images stored:', imageRefs.length);
    console.log('📝 Description stored:', finalDescription);
    console.log('📋 Rules stored:', finalRules);
    console.log('🏷️ Facilities stored:', facilitiesArray);

    // Return success response
    res.status(201).json({
      success: true,
      message: 'PG added successfully and is pending admin approval',
      data: {
        pgId,
        pgOwnerId,
        name: name.trim(),
        city: city.trim(),
        area: area?.trim() || '',
        rent: rentAmount,
        description: finalDescription, // Include in response
        rules: finalRules, // Include in response
        facilities: facilitiesArray, // Include in response
        slug: generateSlug(name, city, pgId),
        hasImages: imageRefs.length > 0,
        imageCount: imageRefs.length,
        status: status,
        approvalStatus: status,
        pgType: pgType,
        food: food,
        createdAt: timestamp,
        images: imageRefs.map(ref => ({
          id: ref.firestoreId,
          index: ref.index
        }))
      }
    });

  } catch (error) {
    console.error('❌❌❌ Error adding PG:', error);
    console.error('Error stack:', error.stack);
    
    if (error.code === 'permission-denied') {
      return res.status(403).json({ 
        success: false, 
        error: 'Permission denied. Check Firebase rules.' 
      });
    }
    
    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ 
          success: false, 
          error: 'File too large. Maximum size is 5MB per image.' 
        });
      }
      if (error.code === 'LIMIT_FILE_COUNT') {
        return res.status(400).json({ 
          success: false, 
          error: 'Too many files. Maximum 8 images allowed.' 
        });
      }
      return res.status(400).json({ 
        success: false, 
        error: error.message 
      });
    }
    
    res.status(500).json({ 
      success: false, 
      error: 'Failed to add PG', 
      details: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});



/* -------------------- GET ALL PG OWNERS WITH IMAGES FROM FIRESTORE -------------------- */
app.get('/api/all-pg-data', async (req, res) => {
  try {
    console.log('📋 Fetching all PG owners with images from Firestore');
    
    // 1. Get all PG owners from Realtime Database
    const pgOwnersRef = realtimeDatabase.ref('pgowners');
    const snapshot = await pgOwnersRef.once('value');
    
    if (!snapshot.exists()) {
      return res.status(200).json({
        success: true,
        message: 'No PG owners found',
        data: [],
        count: 0
      });
    }

    const owners = snapshot.val();
    const result = [];
    
    console.log(`👥 Found ${Object.keys(owners).length} PG owners`);

    // 2. Iterate through each owner
    for (const [ownerId, ownerData] of Object.entries(owners)) {
      console.log(`🔍 Processing owner: ${ownerId}`);
      
      // Create owner object with ALL original data
      const ownerInfo = {
        id: ownerId,
        ...ownerData, // Include ALL original owner data
        pgs: [] // Initialize pgs array to be populated
      };

      // 3. Check if owner has PGs
      if (ownerData.pgs) {
        let ownerPGs = [];
        
        // Handle both array and object formats
        if (Array.isArray(ownerData.pgs)) {
          ownerPGs = ownerData.pgs;
        } else if (typeof ownerData.pgs === 'object') {
          ownerPGs = Object.values(ownerData.pgs);
        }

        console.log(`📦 Processing ${ownerPGs.length} PGs for owner ${ownerId}`);

        // 4. Process each PG and fetch its images from Firestore
        for (const pg of ownerPGs) {
          if (pg && pg.pgId) {
            console.log(`🖼️ Fetching images for PG: ${pg.pgId} - ${pg.name}`);
            
            // Get images from Firestore for this PG
            const images = await fetchImagesFromFirestore(pg.pgId);
            
            if (images.length > 0) {
              console.log(`✅ Found ${images.length} images for PG ${pg.pgId}`);
            }
            
            // Create PG object with ALL original data PLUS images
            const completePG = {
              ...pg, // Include ALL original PG data
              firestoreImages: images // Add images from Firestore
            };
            
            ownerInfo.pgs.push(completePG);
          }
        }
      }

      result.push(ownerInfo);
    }

    console.log(`✅ Successfully processed ${result.length} owners with their PGs and images`);

    res.status(200).json({
      success: true,
      message: 'PG owners fetched successfully with images',
      timestamp: new Date().toISOString(),
      data: result,
      count: result.length
    });

  } catch (error) {
    console.error('❌ Error fetching PG data:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch PG data',
      details: error.message
    });
  }
});

/* -------------------- HELPER FUNCTION TO FETCH IMAGES FROM FIRESTORE -------------------- */
async function fetchImagesFromFirestore(pgId) {
  try {
    const images = [];
    
    // Method 1: Get individual image documents with this pgId
    const imagesSnapshot = await firestore
      .collection('pg_images')
      .where('pgId', '==', pgId)
      .orderBy('index', 'asc')
      .get();
    
    if (!imagesSnapshot.empty) {
      console.log(`✅ Found ${imagesSnapshot.size} individual image documents for PG ${pgId}`);
      imagesSnapshot.forEach(doc => {
        const data = doc.data();
        if (data.imageData) {
          // Format image data as data URL if needed
          let imageUrl = data.imageData;
          if (typeof imageUrl === 'string' && !imageUrl.startsWith('data:')) {
            const mimeType = data.imageMetadata?.mimetype || 'image/jpeg';
            imageUrl = `data:${mimeType};base64,${imageUrl}`;
          }
          
          images.push({
            id: doc.id,
            ...data, // Include ALL original image data
            imageData: imageUrl // Ensure imageData is properly formatted
          });
        }
      });
    }
    
    // Method 2: Check master document if no individual images found
    if (images.length === 0) {
      const masterDoc = await firestore.collection('pg_images').doc(pgId).get();
      
      if (masterDoc.exists) {
        const masterData = masterDoc.data();
        console.log(`📋 Found master document for PG ${pgId}:`, masterData);
        
        // If master document has imageIds array
        if (masterData.imageIds && Array.isArray(masterData.imageIds)) {
          console.log(`📋 Found ${masterData.imageIds.length} image IDs in master document`);
          
          // Fetch each image by its ID
          for (const imageId of masterData.imageIds) {
            try {
              const imageDoc = await firestore.collection('pg_images').doc(imageId).get();
              if (imageDoc.exists) {
                const imageData = imageDoc.data();
                if (imageData.imageData) {
                  let imageUrl = imageData.imageData;
                  if (typeof imageUrl === 'string' && !imageUrl.startsWith('data:')) {
                    const mimeType = imageData.imageMetadata?.mimetype || 'image/jpeg';
                    imageUrl = `data:${mimeType};base64,${imageUrl}`;
                  }
                  
                  images.push({
                    id: imageDoc.id,
                    ...imageData,
                    imageData: imageUrl
                  });
                }
              }
            } catch (err) {
              console.error(`Error fetching image ${imageId}:`, err);
            }
          }
        }
        
        // If master document has direct images array
        if (masterData.images && Array.isArray(masterData.images)) {
          console.log(`📋 Found ${masterData.images.length} images directly in master document`);
          masterData.images.forEach((image, index) => {
            if (image.imageData) {
              let imageUrl = image.imageData;
              if (typeof imageUrl === 'string' && !imageUrl.startsWith('data:')) {
                const mimeType = image.imageMetadata?.mimetype || 'image/jpeg';
                imageUrl = `data:${mimeType};base64,${imageUrl}`;
              }
              
              images.push({
                id: `${pgId}_image_${index}`,
                ...image,
                imageData: imageUrl
              });
            }
          });
        }
      }
    }
    
    // Sort images by index
    images.sort((a, b) => (a.index || 0) - (b.index || 0));
    
    return images;
    
  } catch (error) {
    console.error(`❌ Error fetching images for PG ${pgId}:`, error);
    return [];
  }
}

/* -------------------- GET SINGLE PG BY ID WITH IMAGES -------------------- */
app.get('/api/pg/:pgId', async (req, res) => {
  try {
    const { pgId } = req.params;
    
    console.log(`🔍 Fetching PG ${pgId} with images`);

    // Search for the PG in all owners
    const pgOwnersRef = realtimeDatabase.ref('pgowners');
    const snapshot = await pgOwnersRef.once('value');
    
    if (!snapshot.exists()) {
      return res.status(404).json({
        success: false,
        error: 'No PG owners found'
      });
    }

    const owners = snapshot.val();
    let foundPG = null;
    let foundOwnerId = null;
    let foundOwnerData = null;

    // Search through all owners
    for (const [ownerId, ownerData] of Object.entries(owners)) {
      if (ownerData.pgs) {
        // Check object format
        if (typeof ownerData.pgs === 'object' && ownerData.pgs[pgId]) {
          foundPG = ownerData.pgs[pgId];
          foundOwnerId = ownerId;
          foundOwnerData = ownerData;
          break;
        }
        
        // Check array format
        if (Array.isArray(ownerData.pgs)) {
          const pg = ownerData.pgs.find(p => p && (p.pgId === pgId || p.id === pgId));
          if (pg) {
            foundPG = pg;
            foundOwnerId = ownerId;
            foundOwnerData = ownerData;
            break;
          }
        }
      }
    }

    if (!foundPG) {
      return res.status(404).json({
        success: false,
        error: 'PG not found'
      });
    }

    // Fetch images from Firestore
    const images = await fetchImagesFromFirestore(pgId);

    // Create complete PG object with ALL original data plus images
    const completePG = {
      ...foundPG,
      ownerId: foundOwnerId,
      ownerData: foundOwnerData, // Include ALL owner data
      firestoreImages: images
    };

    res.json({
      success: true,
      data: completePG
    });

  } catch (error) {
    console.error('❌ Error fetching PG:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch PG',
      details: error.message
    });
  }
});

/* -------------------- GET ALL IMAGES FROM FIRESTORE -------------------- */
app.get('/api/all-images', async (req, res) => {
  try {
    console.log('📸 Fetching all images from Firestore pg_images collection');
    
    const images = [];
    
    // Get all documents from pg_images collection
    const imagesSnapshot = await firestore
      .collection('pg_images')
      .get();
    
    if (imagesSnapshot.empty) {
      console.log('⚠️ No images found in Firestore');
      return res.json({
        success: true,
        message: 'No images found',
        data: [],
        count: 0
      });
    }

    console.log(`✅ Found ${imagesSnapshot.size} documents in pg_images collection`);
    
    // Process each document
    imagesSnapshot.forEach(doc => {
      const data = doc.data();
      
      // Format image data if it exists
      let imageData = data.imageData;
      if (imageData && typeof imageData === 'string' && !imageData.startsWith('data:')) {
        const mimeType = data.imageMetadata?.mimetype || 'image/jpeg';
        imageData = `data:${mimeType};base64,${imageData}`;
      }
      
      images.push({
        id: doc.id,
        ...data,
        imageData: imageData, // Formatted image data
        // Add a preview version (first 100 chars) for debugging if needed
        _preview: imageData ? imageData.substring(0, 100) + '...' : null
      });
    });

    // Group images by pgId for easier reference
    const imagesByPgId = {};
    images.forEach(image => {
      const pgId = image.pgId;
      if (!imagesByPgId[pgId]) {
        imagesByPgId[pgId] = [];
      }
      imagesByPgId[pgId].push(image);
    });

    res.json({
      success: true,
      message: 'Images fetched successfully',
      timestamp: new Date().toISOString(),
      stats: {
        totalImages: images.length,
        totalDocuments: imagesSnapshot.size,
        uniquePGs: Object.keys(imagesByPgId).length
      },
      data: images,
      groupedByPgId: imagesByPgId,
      count: images.length
    });

  } catch (error) {
    console.error('❌ Error fetching all images:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch images',
      details: error.message
    });
  }
});

/* -------------------- GET IMAGES BY PG ID -------------------- */
app.get('/api/images/pg/:pgId', async (req, res) => {
  try {
    const { pgId } = req.params;
    
    console.log(`📸 Fetching images for PG ID: ${pgId}`);
    
    const images = [];
    
    // Method 1: Get individual image documents with this pgId
    const imagesSnapshot = await firestore
      .collection('pg_images')
      .where('pgId', '==', pgId)
      .orderBy('index', 'asc')
      .get();
    
    if (!imagesSnapshot.empty) {
      console.log(`✅ Found ${imagesSnapshot.size} individual image documents for PG ${pgId}`);
      imagesSnapshot.forEach(doc => {
        const data = doc.data();
        
        // Format image data
        let imageData = data.imageData;
        if (imageData && typeof imageData === 'string' && !imageData.startsWith('data:')) {
          const mimeType = data.imageMetadata?.mimetype || 'image/jpeg';
          imageData = `data:${mimeType};base64,${imageData}`;
        }
        
        images.push({
          id: doc.id,
          ...data,
          imageData: imageData
        });
      });
    }
    
    // Method 2: Check master document
    if (images.length === 0) {
      const masterDoc = await firestore.collection('pg_images').doc(pgId).get();
      
      if (masterDoc.exists) {
        const masterData = masterDoc.data();
        console.log(`📋 Found master document for PG ${pgId}`);
        
        // If master document has imageIds array
        if (masterData.imageIds && Array.isArray(masterData.imageIds)) {
          console.log(`📋 Found ${masterData.imageIds.length} image IDs in master document`);
          
          for (const imageId of masterData.imageIds) {
            try {
              const imageDoc = await firestore.collection('pg_images').doc(imageId).get();
              if (imageDoc.exists) {
                const imageData = imageDoc.data();
                
                // Format image data
                let formattedImageData = imageData.imageData;
                if (formattedImageData && typeof formattedImageData === 'string' && !formattedImageData.startsWith('data:')) {
                  const mimeType = imageData.imageMetadata?.mimetype || 'image/jpeg';
                  formattedImageData = `data:${mimeType};base64,${formattedImageData}`;
                }
                
                images.push({
                  id: imageDoc.id,
                  ...imageData,
                  imageData: formattedImageData
                });
              }
            } catch (err) {
              console.error(`Error fetching image ${imageId}:`, err);
            }
          }
        }
        
        // If master document has direct images array
        if (masterData.images && Array.isArray(masterData.images)) {
          console.log(`📋 Found ${masterData.images.length} images directly in master document`);
          masterData.images.forEach((image, index) => {
            let formattedImageData = image.imageData;
            if (formattedImageData && typeof formattedImageData === 'string' && !formattedImageData.startsWith('data:')) {
              const mimeType = image.imageMetadata?.mimetype || 'image/jpeg';
              formattedImageData = `data:${mimeType};base64,${formattedImageData}`;
            }
            
            images.push({
              id: `${pgId}_image_${index}`,
              ...image,
              imageData: formattedImageData
            });
          });
        }
      }
    }
    
    // Sort by index
    images.sort((a, b) => (a.index || 0) - (b.index || 0));

    res.json({
      success: true,
      pgId: pgId,
      count: images.length,
      data: images
    });

  } catch (error) {
    console.error(`❌ Error fetching images for PG ${pgId}:`, error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch images',
      details: error.message
    });
  }
});





/* -------------------- GET USER BY PHONE -------------------- */
app.get("/get-user", async (req, res) => {
  try {
    const { phone } = req.query;

    if (!phone) {
      return res.status(400).json({
        success: false,
        message: "Phone number is required"
      });
    }

    // Query the 'users' node in Realtime Database, ordered by child 'phone'
    const snapshot = await admin.database()
      .ref("users")
      .orderByChild("phone")
      .equalTo(phone)
      .once("value");

    if (!snapshot.exists()) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }

    // Extract the user data (there should be only one)
    let userData;
    snapshot.forEach((childSnapshot) => {
      userData = childSnapshot.val();
      // IMPORTANT: Remove the password field before sending to frontend
      delete userData.password;
    });

    res.status(200).json({
      success: true,
      user: userData
    });

  } catch (error) {
    console.error("❌ Error fetching user:", error);
    res.status(500).json({
      success: false,
      message: "Server error while fetching user"
    });
  }
});

/* -------------------- ADD ROOMMATE DETAILS API -------------------- */
app.post("/add-roommate-details", async (req, res) => {
  try {
    console.log("📥 Received roommate details request");
    console.log("Request body:", req.body);

    const {
      phone,
      age,
      occupation,
      gender,
      city,
      location,
      budget,
      roomType,
      subjective,
      foodPreference,
      sleepHabit,
      studyHabit,
      lifestyle,
      photos
    } = req.body;

    // Validation
    if (!phone) {
      return res.status(400).json({
        success: false,
        message: "User phone number is required"
      });
    }

    if (!age || !occupation || !gender || !city || !location || !budget || !roomType) {
      return res.status(400).json({
        success: false,
        message: "Please fill all required fields"
      });
    }

    // First, find the user by phone number to get their userId
    // FIXED: Use realtimeDatabase instead of admin.database()
    const usersSnapshot = await realtimeDatabase
      .ref("users")
      .orderByChild("phone")
      .equalTo(phone)
      .once("value");

    if (!usersSnapshot.exists()) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }

    let userId;
    let userData;
    usersSnapshot.forEach((child) => {
      userId = child.key;
      userData = child.val();
    });

    console.log(`✅ Found user: ${userId}`);

    // Create a unique ID for the roommate details entry
    // FIXED: Use realtimeDatabase instead of admin.database()
    const roommateDetailsId = realtimeDatabase.ref().push().key;
    
    // Current timestamp
    const timestamp = new Date().toISOString();

    // Prepare roommate details data
    const roommateData = {
      roommateDetailsId,
      userId,
      userPhone: phone,
      userName: userData.name || "Unknown",
      age,
      occupation,
      gender,
      city,
      location,
      budget: parseFloat(budget),
      roomType,
      subjective: subjective || "",
      foodPreference: foodPreference || "",
      sleepHabit: sleepHabit || "",
      studyHabit: studyHabit || "",
      lifestyle: lifestyle || "",
      photos: photos || [],
      createdAt: timestamp,
      updatedAt: timestamp,
      status: "active"
    };

    // Store in Realtime Database under users -> userId -> roommateDetails -> roommateDetailsId
    // FIXED: Use realtimeDatabase instead of admin.database()
    await realtimeDatabase
      .ref(`users/${userId}/roommateDetails/${roommateDetailsId}`)
      .set(roommateData);

    console.log(`✅ Roommate details added for user: ${phone} (${userId})`);

    res.status(201).json({
      success: true,
      message: "Roommate details added successfully",
      data: {
        roommateDetailsId,
        userId,
        createdAt: timestamp
      }
    });

  } catch (error) {
    console.error("❌ Error adding roommate details:", error);
    res.status(500).json({
      success: false,
      message: "Server error while adding roommate details",
      error: error.message
    });
  }
});


// Add this at the top of your routes for testing
app.get("/test", (req, res) => {
  res.json({ 
    success: true, 
    message: "Backend server is running!",
    timestamp: new Date().toISOString()
  });
});

/* -------------------- GET USER BY PHONE -------------------- */
app.get("/get-user", async (req, res) => {
  try {
    const { phone } = req.query;

    if (!phone) {
      return res.status(400).json({
        success: false,
        message: "Phone number is required"
      });
    }

    // FIXED: Use realtimeDatabase instead of admin.database()
    const snapshot = await realtimeDatabase
      .ref("users")
      .orderByChild("phone")
      .equalTo(phone)
      .once("value");

    if (!snapshot.exists()) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }

    // Extract the user data
    let userData;
    snapshot.forEach((childSnapshot) => {
      userData = childSnapshot.val();
      // Remove the password field before sending to frontend
      if (userData.password) {
        delete userData.password;
      }
    });

    res.status(200).json({
      success: true,
      user: userData
    });

  } catch (error) {
    console.error("❌ Error fetching user:", error);
    res.status(500).json({
      success: false,
      message: "Server error while fetching user"
    });
  }
});

/* -------------------- GET ALL USERS EXCEPT LOGGED IN USER -------------------- */
app.get("/get-all-users", async (req, res) => {
  try {
    const { excludePhone } = req.query;
    
    console.log(`📥 Fetching all users except: ${excludePhone || 'none'}`);

    // Get all users from Realtime Database
    const snapshot = await realtimeDatabase
      .ref("users")
      .once("value");

    if (!snapshot.exists()) {
      return res.json({
        success: true,
        users: [],
        message: "No users found"
      });
    }

    const users = [];
    snapshot.forEach((childSnapshot) => {
      const userData = childSnapshot.val();
      
      // Skip the logged-in user if excludePhone is provided
      if (excludePhone && userData.phone === excludePhone) {
        return;
      }
      
      // Remove sensitive data
      delete userData.password;
      
      users.push({
        userId: childSnapshot.key,
        ...userData
      });
    });

    console.log(`✅ Found ${users.length} users`);

    res.status(200).json({
      success: true,
      users: users,
      count: users.length
    });

  } catch (error) {
    console.error("❌ Error fetching users:", error);
    res.status(500).json({
      success: false,
      message: "Server error while fetching users",
      error: error.message
    });
  }
});

/* -------------------- GET ALL ROOMMATE DETAILS (EXCEPT LOGGED IN USER) -------------------- */
app.get("/get-all-roommate-details", async (req, res) => {
  try {
    const { excludePhone } = req.query;
    
    console.log(`📥 Fetching all roommate details except user: ${excludePhone || 'none'}`);

    // First, get all users
    const usersSnapshot = await realtimeDatabase
      .ref("users")
      .once("value");

    if (!usersSnapshot.exists()) {
      return res.json({
        success: true,
        roommateDetails: [],
        message: "No users found"
      });
    }

    const allRoommateDetails = [];

    // Loop through each user
    for (const [userId, userData] of Object.entries(usersSnapshot.val() || {})) {
      
      // Skip the logged-in user if excludePhone is provided
      if (excludePhone && userData.phone === excludePhone) {
        continue;
      }

      // Get roommate details subcollection for this user
      const roommateSnapshot = await realtimeDatabase
        .ref(`users/${userId}/roommateDetails`)
        .once("value");

      if (roommateSnapshot.exists()) {
        const roommateDetails = roommateSnapshot.val();
        
        // Add each roommate detail with user info
        Object.entries(roommateDetails).forEach(([detailId, detailData]) => {
          allRoommateDetails.push({
            roommateDetailId: detailId,
            userId: userId,
            userInfo: {
              name: userData.name,
              phone: userData.phone,
              email: userData.email,
              gender: userData.gender,
              location: userData.location
            },
            ...detailData
          });
        });
      }
    }

    console.log(`✅ Found ${allRoommateDetails.length} roommate details`);

    res.status(200).json({
      success: true,
      roommateDetails: allRoommateDetails,
      count: allRoommateDetails.length
    });

  } catch (error) {
    console.error("❌ Error fetching roommate details:", error);
    res.status(500).json({
      success: false,
      message: "Server error while fetching roommate details",
      error: error.message
    });
  }
});

/* -------------------- GET ROOMMATE DETAILS BY USER ID -------------------- */
app.get("/get-roommate-details/:userId", async (req, res) => {
  try {
    const { userId } = req.params;
    
    console.log(`📥 Fetching roommate details for user: ${userId}`);

    // Get user data first
    const userSnapshot = await realtimeDatabase
      .ref(`users/${userId}`)
      .once("value");

    if (!userSnapshot.exists()) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }

    const userData = userSnapshot.val();
    delete userData.password;

    // Get roommate details subcollection
    const roommateSnapshot = await realtimeDatabase
      .ref(`users/${userId}/roommateDetails`)
      .once("value");

    const roommateDetails = [];
    if (roommateSnapshot.exists()) {
      roommateSnapshot.forEach((childSnapshot) => {
        roommateDetails.push({
          roommateDetailId: childSnapshot.key,
          ...childSnapshot.val()
        });
      });
    }

    console.log(`✅ Found ${roommateDetails.length} roommate details for user ${userId}`);

    res.status(200).json({
      success: true,
      user: userData,
      roommateDetails: roommateDetails,
      count: roommateDetails.length
    });

  } catch (error) {
    console.error("❌ Error fetching user roommate details:", error);
    res.status(500).json({
      success: false,
      message: "Server error while fetching user roommate details",
      error: error.message
    });
  }
});



/* -------------------- PG OWNER SIGNUP API -------------------- */
app.post("/pgowner-signup", async (req, res) => {
  try {
    console.log("📥 Received PG Owner signup request");
    console.log("Request body:", req.body);

    const {
      firstName,
      lastName,
      email,
      phone,
      district,
      state,
      area,
      address,
      password,
      confirmPassword
    } = req.body;

    // ============================================
    // VALIDATION CHECKS
    // ============================================

    // Check if all required fields are present
    if (!firstName || !lastName || !email || !phone || !district || !state || !area || !address || !password || !confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "All fields are required"
      });
    }

    // Check if passwords match
    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Passwords do not match"
      });
    }

    // Check password length
    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters long"
      });
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid email address"
      });
    }

    // Validate phone number (10 digits)
    const phoneRegex = /^\d{10}$/;
    if (!phoneRegex.test(phone)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid 10-digit phone number"
      });
    }

    // ============================================
    // CHECK IF USER ALREADY EXISTS
    // ============================================

    // Check if email already exists in pgowners collection
    const emailSnapshot = await realtimeDatabase
      .ref("pgowners")
      .orderByChild("email")
      .equalTo(email)
      .once("value");

    if (emailSnapshot.exists()) {
      return res.status(400).json({
        success: false,
        message: "Email already registered"
      });
    }

    // Check if phone already exists in pgowners collection
    const phoneSnapshot = await realtimeDatabase
      .ref("pgowners")
      .orderByChild("phone")
      .equalTo(phone)
      .once("value");

    if (phoneSnapshot.exists()) {
      return res.status(400).json({
        success: false,
        message: "Phone number already registered"
      });
    }

    // ============================================
    // CREATE NEW PG OWNER
    // ============================================

    // Hash the password for security
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create a new unique ID for the PG owner
    const newPGOwnerRef = realtimeDatabase.ref("pgowners").push();
    const pgOwnerId = newPGOwnerRef.key;
    
    // Current timestamp
    const timestamp = new Date().toISOString();

    // Prepare PG owner data
    const pgOwnerData = {
      pgOwnerId,
      firstName,
      lastName,
      fullName: `${firstName} ${lastName}`,
      email,
      phone,
      district,
      state,
      area,
      address,
      password: hashedPassword, // Store hashed password, never plain text
      createdAt: timestamp,
      updatedAt: timestamp,
      status: "active",
      verified: false, // Email/phone verification status
      
      // Empty collections that will be populated later
      properties: {}, // Will store properties owned by this PG owner
      bookings: {}    // Will store booking requests from tenants
    };

    // Save to Firebase Realtime Database under "pgowners" collection
    await newPGOwnerRef.set(pgOwnerData);

    console.log(`✅ PG Owner created successfully with ID: ${pgOwnerId}`);

    // ============================================
    // SEND SUCCESS RESPONSE (without password)
    // ============================================

    // Remove password from response data for security
    const responseData = {
      pgOwnerId,
      firstName,
      lastName,
      fullName: `${firstName} ${lastName}`,
      email,
      phone,
      district,
      state,
      area,
      address,
      createdAt: timestamp,
      status: "active",
      verified: false
    };

    res.status(201).json({
      success: true,
      message: "PG Owner registered successfully",
      data: responseData
    });

  } catch (error) {
    console.error("❌ Error in PG Owner signup:", error);
    res.status(500).json({
      success: false,
      message: "Server error during registration. Please try again.",
      error: error.message
    });
  }
});

/* -------------------- PG OWNER LOGIN API (POST) -------------------- */
app.post("/pgowner-login", async (req, res) => {
  try {
    console.log("📥 Received PG Owner login request");
    console.log("Request body:", req.body);

    const { phone, password } = req.body;

    // Validation
    if (!phone || !password) {
      return res.status(400).json({
        success: false,
        message: "Phone number and password are required"
      });
    }

    const phoneRegex = /^\d{10}$/;
    if (!phoneRegex.test(phone)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid 10-digit phone number"
      });
    }

    // Find PG owner by phone
    const snapshot = await realtimeDatabase
      .ref("pgowners")
      .orderByChild("phone")
      .equalTo(phone)
      .once("value");

    if (!snapshot.exists()) {
      return res.status(401).json({
        success: false,
        message: "Invalid phone number or password"
      });
    }

    let pgOwnerData;
    let pgOwnerId;
    
    snapshot.forEach((child) => {
      pgOwnerId = child.key;
      pgOwnerData = child.val();
    });

    // Verify password
    const isMatch = await bcrypt.compare(password, pgOwnerData.password);

    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: "Invalid phone number or password"
      });
    }

    // Update last login
    await realtimeDatabase
      .ref(`pgowners/${pgOwnerId}`)
      .update({
        lastLogin: new Date().toISOString()
      });

    // Prepare response (remove password)
    const responseData = {
      pgOwnerId,
      firstName: pgOwnerData.firstName,
      lastName: pgOwnerData.lastName,
      fullName: pgOwnerData.fullName || `${pgOwnerData.firstName} ${pgOwnerData.lastName}`,
      email: pgOwnerData.email,
      phone: pgOwnerData.phone,
      district: pgOwnerData.district,
      state: pgOwnerData.state,
      area: pgOwnerData.area,
      address: pgOwnerData.address,
      createdAt: pgOwnerData.createdAt,
      status: pgOwnerData.status || "active",
      verified: pgOwnerData.verified || false
    };

    console.log(`✅ PG Owner logged in successfully: ${pgOwnerId}`);

    res.status(200).json({
      success: true,
      message: "Login successful",
      data: responseData
    });

  } catch (error) {
    console.error("❌ Error in PG Owner login:", error);
    res.status(500).json({
      success: false,
      message: "Server error during login. Please try again.",
      error: error.message
    });
  }
});

/* -------------------- GET PG OWNER PROFILE (Optional - for fetching data after login) -------------------- */
app.get("/get-pgowner", async (req, res) => {
  try {
    const { phone } = req.query;

    if (!phone) {
      return res.status(400).json({
        success: false,
        message: "Phone number is required"
      });
    }

    const snapshot = await realtimeDatabase
      .ref("pgowners")
      .orderByChild("phone")
      .equalTo(phone)
      .once("value");

    if (!snapshot.exists()) {
      return res.status(404).json({
        success: false,
        message: "PG Owner not found"
      });
    }

    let pgOwnerData;
    let pgOwnerId;
    
    snapshot.forEach((child) => {
      pgOwnerId = child.key;
      pgOwnerData = child.val();
    });

    // Remove password
    delete pgOwnerData.password;

    res.status(200).json({
      success: true,
      message: "PG Owner profile fetched successfully",
      data: {
        pgOwnerId,
        ...pgOwnerData
      }
    });

  } catch (error) {
    console.error("❌ Error fetching PG Owner profile:", error);
    res.status(500).json({
      success: false,
      message: "Server error while fetching profile",
      error: error.message
    });
  }
});

/* -------------------- GET PG OWNER'S PGS -------------------- */
app.get("/pgowners/:ownerId/pgs", async (req, res) => {
  try {
    const { ownerId } = req.params;
    
    console.log(`📥 Fetching PGs for owner: ${ownerId}`);
    
    const pgsRef = realtimeDatabase.ref(`pgowners/${ownerId}/pgs`);
    const snapshot = await pgsRef.once('value');
    
    if (!snapshot.exists()) {
      return res.json({
        success: true,
        message: 'No PGs found for this owner',
        data: {}
      });
    }
    
    const pgs = snapshot.val();
    
    console.log(`✅ Found ${Object.keys(pgs).length} PGs for owner ${ownerId}`);
    
    res.json({
      success: true,
      data: pgs,
      count: Object.keys(pgs).length
    });
    
  } catch (error) {
    console.error('❌ Error fetching owner PGs:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch PGs',
      details: error.message
    });
  }
});


/* -------------------- UPDATE PG STATUS API (Unified) -------------------- */
app.put("/api/pg/:pgId/status", async (req, res) => {
  try {
    const { pgId } = req.params;
    const { status, reason, updatedBy } = req.body;
    
    // Validate status
    const validStatuses = ['pending', 'approved', 'rejected', 'blocked', 'active'];
    if (!status || !validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        error: `Invalid status. Must be one of: ${validStatuses.join(', ')}`
      });
    }
    
    // Validate reason for rejection/block
    if ((status === 'rejected' || status === 'blocked') && (!reason || !reason.trim())) {
      return res.status(400).json({
        success: false,
        error: `${status === 'rejected' ? 'Rejection' : 'Block'} reason is required`
      });
    }
    
    console.log(`📝 Updating PG ${pgId} status to: ${status}`);
    if (reason) console.log('Reason:', reason);
    
    const timestamp = new Date().toISOString();
    const adminId = updatedBy || localStorage.getItem("adminId") || "admin";
    
    // First, find which owner has this PG
    const pgOwnersRef = realtimeDatabase.ref('pgowners');
    const snapshot = await pgOwnersRef.once('value');
    
    if (!snapshot.exists()) {
      return res.status(404).json({
        success: false,
        error: 'No PG owners found'
      });
    }
    
    const owners = snapshot.val();
    let foundOwnerId = null;
    let foundPGRef = null;
    let foundPGData = null;
    
    // Search for the PG in all owners
    for (const [ownerId, ownerData] of Object.entries(owners)) {
      if (ownerData.pgs) {
        // Check if pgs is an object with pgId keys
        if (typeof ownerData.pgs === 'object' && ownerData.pgs[pgId]) {
          foundOwnerId = ownerId;
          foundPGRef = realtimeDatabase.ref(`pgowners/${ownerId}/pgs/${pgId}`);
          foundPGData = ownerData.pgs[pgId];
          break;
        }
        
        // Check if pgs is an array
        if (Array.isArray(ownerData.pgs)) {
          const pgIndex = ownerData.pgs.findIndex(p => p && (p.pgId === pgId || p.id === pgId));
          if (pgIndex !== -1) {
            foundOwnerId = ownerId;
            foundPGRef = realtimeDatabase.ref(`pgowners/${ownerId}/pgs/${pgIndex}`);
            foundPGData = ownerData.pgs[pgIndex];
            break;
          }
        }
      }
    }
    
    if (!foundOwnerId || !foundPGRef || !foundPGData) {
      return res.status(404).json({
        success: false,
        error: 'PG not found'
      });
    }
    
    console.log(`✅ Found PG in owner: ${foundOwnerId}`);
    
    // Prepare update data based on status
    const updateData = {
      status: status,
      approvalStatus: status,
      updatedAt: timestamp,
      lastUpdatedBy: adminId
    };
    
    // Add status-specific fields
    if (status === 'approved' || status === 'active') {
      updateData.isActive = true;
      updateData.isVerified = true;
      updateData.isBlocked = false;
      updateData.approvedAt = timestamp;
      updateData.approvedBy = adminId;
      updateData.rejectionReason = null;
      updateData.blockReason = null;
    } 
    else if (status === 'rejected') {
      updateData.isActive = false;
      updateData.isVerified = false;
      updateData.isBlocked = false;
      updateData.rejectedAt = timestamp;
      updateData.rejectedBy = adminId;
      updateData.rejectionReason = reason.trim();
      updateData.blockReason = null;
    }
    else if (status === 'blocked') {
      updateData.isActive = false;
      updateData.isVerified = false;
      updateData.isBlocked = true;
      updateData.blockedAt = timestamp;
      updateData.blockedBy = adminId;
      updateData.blockReason = reason.trim();
      updateData.rejectionReason = null;
    }
    else if (status === 'pending') {
      updateData.isActive = false;
      updateData.isVerified = false;
      updateData.isBlocked = false;
      updateData.rejectionReason = null;
      updateData.blockReason = null;
      updateData.approvedAt = null;
      updateData.rejectedAt = null;
      updateData.blockedAt = null;
    }
    
    console.log('Updating PG with data:', updateData);
    
    // 1. Update in pgowners/[ownerId]/pgs/[pgId]
    await foundPGRef.update(updateData);
    console.log('✅ Updated in pgowners collection');
    
    // 2. Update the owner's PG count statistics
    try {
      const ownerRef = realtimeDatabase.ref(`pgowners/${foundOwnerId}`);
      const ownerSnapshot = await ownerRef.once('value');
      const ownerData = ownerSnapshot.val() || {};
      
      // Get all PGs for this owner
      const pgs = ownerData.pgs || {};
      let pendingCount = 0;
      let approvedCount = 0;
      let rejectedCount = 0;
      let blockedCount = 0;
      
      // Handle object format
      Object.values(pgs).forEach(pg => {
        if (pg) {
          const pgStatus = pg.status || pg.approvalStatus;
          if (pgStatus === 'pending') pendingCount++;
          else if (pgStatus === 'approved' || pgStatus === 'active') approvedCount++;
          else if (pgStatus === 'rejected') rejectedCount++;
          else if (pgStatus === 'blocked') blockedCount++;
        }
      });
      
      const ownerUpdateData = {
        pendingPGs: pendingCount,
        approvedPGs: approvedCount,
        rejectedPGs: rejectedCount,
        blockedPGs: blockedCount,
        totalPGs: Object.keys(pgs).length,
        updatedAt: timestamp
      };
      
      // Update last PG status if this is the most recent
      if (foundPGData.createdAt === ownerData.lastPGAdded) {
        ownerUpdateData.lastPGStatus = status;
      }
      
      await ownerRef.update(ownerUpdateData);
      console.log('✅ Updated owner statistics');
    } catch (error) {
      console.error('Error updating owner stats:', error);
    }
    
    console.log(`✅ PG ${pgId} status updated to ${status} successfully`);
    
    // Prepare response message
    let message = `PG ${status} successfully`;
    if (status === 'rejected' && reason) {
      message = `PG rejected with reason: ${reason}`;
    } else if (status === 'blocked' && reason) {
      message = `PG blocked with reason: ${reason}`;
    }
    
    res.json({
      success: true,
      message: message,
      data: {
        pgId,
        ownerId: foundOwnerId,
        status: status,
        updatedAt: timestamp,
        ...(reason && { reason: reason.trim() }),
        updatedBy: adminId
      }
    });
    
  } catch (error) {
    console.error('❌ Error updating PG status:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update PG status',
      details: error.message
    });
  }
});


/* -------------------- GET ALL PG OWNERS -------------------- */
app.get("/pgowners", async (req, res) => {
  try {
    console.log("📥 Fetching all PG owners");
    
    const snapshot = await realtimeDatabase.ref("pgowners").once('value');
    
    if (!snapshot.exists()) {
      return res.json({
        success: true,
        message: "No PG owners found",
        data: []
      });
    }
    
    const owners = [];
    
    snapshot.forEach((childSnapshot) => {
      const ownerId = childSnapshot.key;
      const ownerData = childSnapshot.val();
      
      // Remove password for security
      delete ownerData.password;
      
      owners.push({
        id: ownerId,
        ...ownerData
      });
    });
    
    console.log(`✅ Found ${owners.length} PG owners`);
    
    res.json({
      success: true,
      data: owners,
      count: owners.length
    });
    
  } catch (error) {
    console.error("❌ Error fetching PG owners:", error);
    res.status(500).json({
      success: false,
      error: "Failed to fetch PG owners",
      details: error.message
    });
  }
});




/* -------------------- UPDATE PG API -------------------- */
app.put('/api/pg/:pgId/update', upload.array('photos', 8), async (req, res) => {
  try {
    const { pgId } = req.params;
    console.log(`📝 Updating PG: ${pgId}`);
    console.log('Body:', req.body);
    console.log('Files:', req.files?.length || 0);

    // 1. Find which owner has this PG
    const pgOwnersRef = realtimeDatabase.ref('pgowners');
    const snapshot = await pgOwnersRef.once('value');
    
    if (!snapshot.exists()) {
      return res.status(404).json({ success: false, error: 'No PG owners found' });
    }

    const owners = snapshot.val();
    let foundOwnerId = null;
    let foundPGRef = null;
    let foundPGData = null;

    // Search for the PG in all owners
    for (const [ownerId, ownerData] of Object.entries(owners)) {
      if (ownerData.pgs) {
        // Check object format
        if (typeof ownerData.pgs === 'object' && ownerData.pgs[pgId]) {
          foundOwnerId = ownerId;
          foundPGRef = realtimeDatabase.ref(`pgowners/${ownerId}/pgs/${pgId}`);
          foundPGData = ownerData.pgs[pgId];
          break;
        }
        
        // Check array format
        if (Array.isArray(ownerData.pgs)) {
          const pgIndex = ownerData.pgs.findIndex(p => p && (p.pgId === pgId || p.id === pgId));
          if (pgIndex !== -1) {
            foundOwnerId = ownerId;
            foundPGRef = realtimeDatabase.ref(`pgowners/${ownerId}/pgs/${pgIndex}`);
            foundPGData = ownerData.pgs[pgIndex];
            break;
          }
        }
      }
    }

    if (!foundOwnerId || !foundPGRef) {
      return res.status(404).json({ success: false, error: 'PG not found' });
    }

    // 2. Parse updated data
    const {
      name,
      city,
      area,
      rent,
      contact,
      mapLink,
      rules,
      description,
      pgType,
      food,
      facilities,
      removedImages
    } = req.body;

    // 3. Validate required fields
    if (!name || !city || !rent || !contact) {
      return res.status(400).json({ success: false, error: 'Required fields missing' });
    }

    const timestamp = new Date().toISOString();
    const sanitizedContact = contact.replace(/\D/g, '');
    const rentAmount = parseFloat(rent);

    // 4. Parse facilities
    let facilitiesArray = [];
    if (facilities) {
      if (typeof facilities === 'string') {
        try {
          facilitiesArray = JSON.parse(facilities);
        } catch (e) {
          facilitiesArray = facilities.split(',').map(f => f.trim());
        }
      } else if (Array.isArray(facilities)) {
        facilitiesArray = facilities;
      }
    }

    // 5. Handle removed images
    if (removedImages) {
      let removedImageIds = [];
      if (typeof removedImages === 'string') {
        try {
          removedImageIds = JSON.parse(removedImages);
        } catch (e) {
          removedImageIds = [removedImages];
        }
      } else if (Array.isArray(removedImages)) {
        removedImageIds = removedImages;
      }

      // Delete images from Firestore
      for (const imageId of removedImageIds) {
        if (imageId && !imageId.includes('_image_')) {
          try {
            await firestore.collection('pg_images').doc(imageId).delete();
            console.log(`🗑️ Deleted image: ${imageId}`);
          } catch (err) {
            console.error(`Error deleting image ${imageId}:`, err);
          }
        }
      }
    }

    // 6. Handle new images
    const imageRefs = [];
    if (req.files && req.files.length > 0) {
      const existingImages = foundPGData.images?.refs || [];
      const currentImageCount = existingImages.length;
      
      for (let index = 0; index < req.files.length; index++) {
        const file = req.files[index];
        const base64Image = bufferToBase64(file.buffer, file.mimetype);
        
        const imageDocRef = await firestore.collection('pg_images').add({
          pgId: pgId,
          pgOwnerId: foundOwnerId,
          index: currentImageCount + index,
          imageData: base64Image,
          imageMetadata: {
            originalName: file.originalname,
            size: file.size,
            mimetype: file.mimetype,
            uploadedAt: timestamp
          },
          createdAt: admin.firestore.FieldValue.serverTimestamp()
        });
        
        imageRefs.push({
          id: imageDocRef.id,
          index: currentImageCount + index,
          fileName: file.originalname
        });
      }
    }

    // 7. Update master image document
    const allImageRefs = [...(foundPGData.images?.refs || []), ...imageRefs];
    // Remove deleted images
    const remainingImageRefs = allImageRefs.filter(ref => {
      if (removedImages) {
        let removedIds = [];
        if (typeof removedImages === 'string') {
          try {
            removedIds = JSON.parse(removedImages);
          } catch (e) {
            removedIds = [removedImages];
          }
        } else if (Array.isArray(removedImages)) {
          removedIds = removedImages;
        }
        return !removedIds.includes(ref.id);
      }
      return true;
    });

    // 8. Prepare update data
    const updateData = {
      name: name.trim(),
      city: city.trim(),
      area: area?.trim() || '',
      rent: rentAmount,
      contact: sanitizedContact,
      mapLink: mapLink?.trim() || '',
      rules: rules?.trim() || '',
      description: description?.trim() || '',
      pgType: pgType || 'Mixed',
      food: food || 'Veg',
      facilities: facilitiesArray,
      images: {
        total: remainingImageRefs.length,
        hasImages: remainingImageRefs.length > 0,
        refs: remainingImageRefs
      },
      updatedAt: timestamp,
      meta: {
        ...foundPGData.meta,
        searchKeywords: `${name} ${city} ${area} ${pgType}`.toLowerCase(),
        tags: [
          city.toLowerCase(), 
          area.toLowerCase(), 
          (pgType || 'Mixed').toLowerCase(), 
          (food || 'Veg').toLowerCase(),
          ...facilitiesArray.map(f => f.toLowerCase())
        ]
      }
    };

    // 9. Update in database
    await foundPGRef.update(updateData);
    
    // 10. Update owner's PG list
    const ownerRef = realtimeDatabase.ref(`pgowners/${foundOwnerId}`);
    const ownerSnapshot = await ownerRef.once('value');
    const ownerData = ownerSnapshot.val();
    
    if (ownerData && ownerData.pgs) {
      let updatedPGs;
      
      if (Array.isArray(ownerData.pgs)) {
        updatedPGs = ownerData.pgs.map(pg => {
          if (pg && (pg.pgId === pgId || pg.id === pgId)) {
            return {
              ...pg,
              name: name.trim(),
              city: city.trim(),
              area: area?.trim() || '',
              rent: rentAmount,
              updatedAt: timestamp
            };
          }
          return pg;
        });
      } else if (typeof ownerData.pgs === 'object') {
        updatedPGs = { ...ownerData.pgs };
        if (updatedPGs[pgId]) {
          updatedPGs[pgId] = {
            ...updatedPGs[pgId],
            name: name.trim(),
            city: city.trim(),
            area: area?.trim() || '',
            rent: rentAmount,
            updatedAt: timestamp
          };
        }
      }
      
      await ownerRef.update({
        pgs: updatedPGs,
        updatedAt: timestamp
      });
    }

    console.log(`✅ PG ${pgId} updated successfully`);
    
    res.json({
      success: true,
      message: 'PG updated successfully',
      data: {
        pgId,
        name: name.trim(),
        city: city.trim(),
        updatedAt: timestamp
      }
    });

  } catch (error) {
    console.error('❌ Error updating PG:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update PG',
      details: error.message
    });
  }
});


/* -------------------- DELETE PG API -------------------- */
app.delete('/pgs/:pgId', async (req, res) => {
  try {
    const { pgId } = req.params;
    console.log(`🗑️ Deleting PG: ${pgId}`);

    // 1. Find which owner has this PG
    const pgOwnersRef = realtimeDatabase.ref('pgowners');
    const snapshot = await pgOwnersRef.once('value');
    
    if (!snapshot.exists()) {
      return res.status(404).json({ success: false, error: 'No PG owners found' });
    }

    const owners = snapshot.val();
    let foundOwnerId = null;
    let foundPGRef = null;

    // Search for the PG in all owners
    for (const [ownerId, ownerData] of Object.entries(owners)) {
      if (ownerData.pgs) {
        // Check object format
        if (typeof ownerData.pgs === 'object' && ownerData.pgs[pgId]) {
          foundOwnerId = ownerId;
          foundPGRef = realtimeDatabase.ref(`pgowners/${ownerId}/pgs/${pgId}`);
          break;
        }
        
        // Check array format
        if (Array.isArray(ownerData.pgs)) {
          const pgIndex = ownerData.pgs.findIndex(p => p && (p.pgId === pgId || p.id === pgId));
          if (pgIndex !== -1) {
            foundOwnerId = ownerId;
            foundPGRef = realtimeDatabase.ref(`pgowners/${ownerId}/pgs/${pgIndex}`);
            break;
          }
        }
      }
    }

    if (!foundOwnerId || !foundPGRef) {
      return res.status(404).json({ success: false, error: 'PG not found' });
    }

    // 2. Delete all associated images from Firestore
    const imagesSnapshot = await firestore
      .collection('pg_images')
      .where('pgId', '==', pgId)
      .get();
    
    const deletePromises = [];
    imagesSnapshot.forEach(doc => {
      deletePromises.push(firestore.collection('pg_images').doc(doc.id).delete());
    });
    
    await Promise.all(deletePromises);
    console.log(`🗑️ Deleted ${deletePromises.length} images for PG ${pgId}`);

    // 3. Delete the master image document
    try {
      await firestore.collection('pg_images').doc(pgId).delete();
    } catch (err) {
      console.log('No master document found for PG:', pgId);
    }

    // 4. Delete PG from owner's pgs
    await foundPGRef.remove();

    // 5. Update owner statistics
    const ownerRef = realtimeDatabase.ref(`pgowners/${foundOwnerId}`);
    const ownerSnapshot = await ownerRef.once('value');
    const ownerData = ownerSnapshot.val();
    
    if (ownerData && ownerData.pgs) {
      let remainingPGs;
      let remainingCount = 0;
      
      if (Array.isArray(ownerData.pgs)) {
        remainingPGs = ownerData.pgs.filter(pg => pg && pg.pgId !== pgId && pg.id !== pgId);
        remainingCount = remainingPGs.length;
      } else if (typeof ownerData.pgs === 'object') {
        remainingPGs = { ...ownerData.pgs };
        delete remainingPGs[pgId];
        remainingCount = Object.keys(remainingPGs).length;
      }
      
      // Calculate new stats
      let pendingCount = 0, approvedCount = 0, rejectedCount = 0;
      Object.values(remainingPGs).forEach(pg => {
        const pgStatus = pg.status || pg.approvalStatus;
        if (pgStatus === 'pending') pendingCount++;
        else if (pgStatus === 'approved' || pgStatus === 'active') approvedCount++;
        else if (pgStatus === 'rejected') rejectedCount++;
      });
      
      await ownerRef.update({
        pgs: remainingPGs,
        totalPGs: remainingCount,
        pendingPGs: pendingCount,
        approvedPGs: approvedCount,
        rejectedPGs: rejectedCount,
        updatedAt: new Date().toISOString()
      });
    }

    console.log(`✅ PG ${pgId} deleted successfully`);
    
    res.json({
      success: true,
      message: 'PG deleted successfully',
      data: { pgId }
    });

  } catch (error) {
    console.error('❌ Error deleting PG:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete PG',
      details: error.message
    });
  }
});



// POST API to create booking request in Realtime Database
app.post('/api/create-booking-request', async (req, res) => {
  try {
    const { pgOwnerId, pgId, pgDetails, userPhone } = req.body;
    
    console.log('📝 Booking request received:', { pgOwnerId, pgId, userPhone });
    console.log('📝 PG Details:', pgDetails);
    
    // Validate required fields
    if (!pgOwnerId || !pgId || !pgDetails || !userPhone) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: pgOwnerId, pgId, pgDetails, userPhone'
      });
    }
    
    // Generate a unique booking ID
    const bookingId = Date.now().toString() + '_' + Math.random().toString(36).substr(2, 6);
    const bookingDate = new Date().toISOString();
    
    // Create booking request data
    const bookingData = {
      bookingId: bookingId,
      pgId: pgId,
      pgDetails: {
        name: pgDetails.name,
        rent: pgDetails.rent,
        area: pgDetails.area,
        city: pgDetails.city,
        pgType: pgDetails.pgType,
        food: pgDetails.food,
        imageCount: pgDetails.imageCount || 0,
        hasImages: pgDetails.hasImages || false
      },
      userPhone: userPhone,
      bookingStatus: 'pending',
      bookingDate: bookingDate,
      createdAt: new Date().toISOString()
    };
    
    // Store in Realtime Database: pgowners/{pgOwnerId}/bookingrequests/{bookingId}
    const bookingRef = admin.database().ref(`pgowners/${pgOwnerId}/bookingrequests/${bookingId}`);
    await bookingRef.set(bookingData);
    
    console.log(`✅ Booking request stored in Realtime Database: pgowners/${pgOwnerId}/bookingrequests/${bookingId}`);
    
    res.status(200).json({
      success: true,
      message: 'Booking request created successfully!',
      data: {
        bookingId: bookingId,
        bookingStatus: 'pending',
        bookingDate: bookingDate
      }
    });
    
  } catch (error) {
    console.error('❌ Error creating booking request:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to create booking request',
      details: error.message
    });
  }
});


// PUT API to update booking status in Realtime Database
app.put('/api/booking-request/:bookingId/status', async (req, res) => {
  try {
    const { bookingId } = req.params;
    const { status, ownerId, pgId } = req.body;
    
    console.log('📝 Updating booking status:', { bookingId, status, ownerId, pgId });
    
    // Validate required fields
    if (!bookingId) {
      return res.status(400).json({
        success: false,
        error: 'Booking ID is required'
      });
    }
    
    if (!status) {
      return res.status(400).json({
        success: false,
        error: 'Status is required (pending, confirmed, cancelled, completed)'
      });
    }
    
    if (!ownerId) {
      return res.status(400).json({
        success: false,
        error: 'Owner ID is required'
      });
    }
    
    // Validate status value
    const validStatuses = ['pending', 'confirmed', 'cancelled', 'completed'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        error: `Invalid status. Must be one of: ${validStatuses.join(', ')}`
      });
    }
    
    // Update in Realtime Database: pgowners/{ownerId}/bookingrequests/{bookingId}
    const bookingRef = admin.database().ref(`pgowners/${ownerId}/bookingrequests/${bookingId}`);
    
    // Check if booking exists
    const snapshot = await bookingRef.once('value');
    if (!snapshot.exists()) {
      return res.status(404).json({
        success: false,
        error: 'Booking request not found'
      });
    }
    
    // Update the booking status
    await bookingRef.update({
      bookingStatus: status,
      updatedAt: new Date().toISOString(),
      ...(status === 'confirmed' && { confirmedAt: new Date().toISOString() }),
      ...(status === 'cancelled' && { cancelledAt: new Date().toISOString() }),
      ...(status === 'completed' && { completedAt: new Date().toISOString() })
    });
    
    console.log(`✅ Booking status updated to ${status} for ${bookingId}`);
    
    // If status is confirmed, also update in the PG's subcollection (optional)
    if (status === 'confirmed' && pgId) {
      const pgBookingRef = admin.database()
        .ref(`pgowners/${ownerId}/pgs/${pgId}/bookings/${bookingId}`);
      
      await pgBookingRef.set({
        bookingId,
        status: 'confirmed',
        confirmedAt: new Date().toISOString()
      });
      console.log(`✅ Also updated in PG's bookings: pgowners/${ownerId}/pgs/${pgId}/bookings/${bookingId}`);
    }
    
    res.status(200).json({
      success: true,
      message: `Booking status updated to ${status} successfully!`,
      data: {
        bookingId,
        status,
        updatedAt: new Date().toISOString()
      }
    });
    
  } catch (error) {
    console.error('❌ Error updating booking status:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update booking status',
      details: error.message
    });
  }
});


app.post("/api/save-pg", async (req, res) => {
  try {
    const { userPhone, pg } = req.body;

    if (!userPhone || !pg) {
      return res.status(400).json({
        success: false,
        message: "userPhone and pg data are required",
      });
    }

    // Find user by phone number
    const usersRef = realtimeDatabase.ref("users");
    const snapshot = await usersRef
      .orderByChild("phone")
      .equalTo(userPhone)
      .once("value");

    if (!snapshot.exists()) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Get the user's Firebase key
    const users = snapshot.val();
    const userKey = Object.keys(users)[0];

    // Check if this PG is already saved
    const savedPGRef = realtimeDatabase.ref(
      `users/${userKey}/savedPGs/${pg.pgId}`
    );
    const existingPG = await savedPGRef.once("value");

    if (existingPG.exists()) {
      // PG already saved — remove it (toggle off)
      await savedPGRef.remove();
      return res.status(200).json({
        success: true,
        message: "PG removed from saved list",
        action: "removed",
      });
    }

    // Save PG details under users/{userKey}/savedPGs/{pgId}
    const pgDataToSave = {
      pgId: pg.pgId,
      name: pg.name,
      city: pg.city,
      area: pg.area || "",
      rent: pg.rent,
      pgType: pg.pgType || "",
      food: pg.food || "",
      facilities: pg.facilities || [],
      ownerName: pg.ownerName || "",
      ownerPhone: pg.ownerPhone || "",
      ownerEmail: pg.ownerEmail || "",
        ownerId: pg.ownerId || "",  
      savedAt: new Date().toISOString(),
    };

    await savedPGRef.set(pgDataToSave);

    return res.status(200).json({
      success: true,
      message: "PG saved successfully",
      action: "saved",
      data: pgDataToSave,
    });
  } catch (error) {
    console.error("Error saving PG:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: error.message,
    });
  }
});



// POST API to store roommate request (only uses requester phone number)
app.post('/send-roommate-request', async (req, res) => {
  try {
    const { 
      requesterPhone,     // Phone of user sending request (only from localStorage)
      recipientId         // Firebase ID of recipient
    } = req.body;

    // Validate required fields
    if (!requesterPhone || !recipientId) {
      return res.status(400).json({
        success: false,
        message: 'Missing required fields: requesterPhone and recipientId are required'
      });
    }

    // Find the requester's user ID by their phone number
    const usersRef = realtimeDatabase.ref('users');
    const snapshot = await usersRef.once('value');
    
    let requesterId = null;
    let requesterName = null;
    
    if (snapshot.exists()) {
      const users = snapshot.val();
      // Search for user with matching phone number
      for (const [userId, userData] of Object.entries(users)) {
        if (userData.phone === requesterPhone) {
          requesterId = userId;
          requesterName = userData.name;
          break;
        }
      }
    }
    
    if (!requesterId) {
      return res.status(404).json({
        success: false,
        message: 'Requester not found with the provided phone number'
      });
    }

    // Create request ID
    const requestId = Date.now().toString();
    
    // Create minimal request object with only essential info
    const requestData = {
      requestId: requestId,
      requesterPhone: requesterPhone,  // Store the requester's phone number
      requesterId: requesterId,         // Found from database
      requesterName: requesterName,     // Found from database
      status: 'pending',
      createdAt: new Date().toISOString()
    };

    // Store only in recipient's roommateRequests
    const recipientRequestRef = realtimeDatabase
      .ref(`users/${recipientId}/roommateRequests/${requestId}`);

    await recipientRequestRef.set(requestData);

    res.status(200).json({
      success: true,
      message: 'Roommate request sent successfully',
      requestId: requestId,
      requesterPhone: requesterPhone
    });

  } catch (error) {
    console.error('Error sending roommate request:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to send roommate request',
      error: error.message
    });
  }
});

// GET API to fetch roommate requests for a user
app.get('/get-roommate-requests/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    
    if (!userId) {
      return res.status(400).json({
        success: false,
        message: 'User ID is required'
      });
    }
    
    const requestsRef = realtimeDatabase.ref(`users/${userId}/roommateRequests`);
    const snapshot = await requestsRef.once('value');
    
    const requests = [];
    
    if (snapshot.exists()) {
      const requestsObj = snapshot.val();
      for (const [requestId, requestData] of Object.entries(requestsObj)) {
        requests.push({
          requestId: requestId,
          ...requestData
        });
      }
      
      // Sort by createdAt descending (newest first)
      requests.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    }
    
    res.status(200).json({
      success: true,
      requests: requests,
      count: requests.length
    });
    
  } catch (error) {
    console.error('Error fetching roommate requests:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch roommate requests',
      error: error.message
    });
  }
});

// PUT API to update request status
app.put('/update-request-status/:requestId', async (req, res) => {
  try {
    const { requestId } = req.params;
    const { status, userId, requesterId } = req.body;
    
    if (!requestId || !status || !userId) {
      return res.status(400).json({
        success: false,
        message: 'Missing required fields'
      });
    }
    
    // Valid statuses
    const validStatuses = ['pending', 'accepted', 'rejected', 'cancelled'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid status'
      });
    }
    
    const requestRef = realtimeDatabase.ref(`users/${userId}/roommateRequests/${requestId}`);
    const snapshot = await requestRef.once('value');
    
    if (!snapshot.exists()) {
      return res.status(404).json({
        success: false,
        message: 'Request not found'
      });
    }
    
    // Update the request status
    await requestRef.update({
      status: status,
      updatedAt: new Date().toISOString()
    });
    
    res.status(200).json({
      success: true,
      message: `Request ${status} successfully`
    });
    
  } catch (error) {
    console.error('Error updating request status:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update request status',
      error: error.message
    });
  }
});


app.get("/get-all-users", async (req, res) => {
  try {
    const snapshot = await realtimeDatabase
      .ref("users")
      .once("value");

    if (!snapshot.exists()) {
      return res.status(404).json({
        success: false,
        message: "No users found"
      });
    }

    const users = [];

    snapshot.forEach((childSnapshot) => {
      const userData = childSnapshot.val();

      // Remove password before sending
      if (userData.password) {
        delete userData.password;
      }

      users.push(userData);
    });

    res.status(200).json({
      success: true,
      users: users
    });

  } catch (error) {
    console.error("❌ Error fetching users:", error);
    res.status(500).json({
      success: false,
      message: "Server error while fetching users"
    });
  }
});

/* -------------------- START SERVER -------------------- */
app.listen(port, () => {
  console.log(`🔥 Server running on http://localhost:${port}`);
});