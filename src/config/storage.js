const storageBuckets = {
  productImages: {
    name: 'product-images',
    public: true,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    maxFileSize: 2 * 1024 * 1024
  },
  expenseReceipts: {
    name: 'expense-receipts',
    public: false,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    maxFileSize: 5 * 1024 * 1024
  },
  repairPhotos: {
    name: 'repair-photos',
    public: false,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    maxFileSize: 5 * 1024 * 1024
  },
  paymentAttachments: {
    name: 'payment-attachments',
    public: false,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
    maxFileSize: 10 * 1024 * 1024
  },
  loanDocuments: {
    name: 'loan-documents',
    public: false,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
    maxFileSize: 10 * 1024 * 1024
  },
  purchaseReceiptPhotos: {
    name: 'purchase-receipt-photos',
    public: false,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    maxFileSize: 5 * 1024 * 1024
  },
  vehiclePhotos: {
    name: 'vehicle-photos',
    public: false,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    maxFileSize: 5 * 1024 * 1024
  },
  walkinPhotos: {
    name: 'walkin-photos',
    public: true,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    maxFileSize: 5 * 1024 * 1024
  }
};

const getPublicUrl = (bucket, path) => {
  const supabaseUrl = process.env.SUPABASE_URL;
  return `${supabaseUrl}/storage/v1/object/public/${bucket}/${path}`;
};

module.exports = {
  storageBuckets,
  getPublicUrl
};
