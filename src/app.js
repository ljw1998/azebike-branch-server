const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { generalLimiter } = require('./middleware/rateLimiter');
const errorHandler = require('./middleware/errorHandler');
const { formatErrorResponse, ErrorCodes } = require('./utils/helpers');

const authRoutes = require('./routes/auth.routes');
const catalogueRoutes = require('./routes/catalogue.routes');
const customerRoutes = require('./routes/customer.routes');
const orderRoutes = require('./routes/order.routes');
const walkinRoutes = require('./routes/walkin.routes');
const repairRoutes = require('./routes/repair.routes');
const placesRoutes = require('./routes/places.routes');
const quotationRoutes = require('./routes/quotations.routes');
const invoiceRoutes = require('./routes/invoices.routes');
const receiptVoucherRoutes = require('./routes/receiptVouchers.routes');
const paymentVoucherRoutes = require('./routes/paymentVouchers.routes');
const loanApplicationRoutes = require('./routes/loanApplications.routes');
const loanProviderRoutes = require('./routes/loanProviders.routes');
const notificationRoutes = require('./routes/notifications.routes');
const branchUserRoutes = require('./routes/branchUsers.routes');
const dashboardRoutes = require('./routes/dashboard.routes');
const checklistRoutes = require('./routes/checklists.routes');

const app = express();

// Security
app.use(helmet());

// CORS
const corsOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim());

app.use(
  cors({
    origin: corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Branch-Id'],
  })
);

// Body parsing
app.use(express.json({ limit: '10mb' }));

// Rate limiting
app.use(generalLimiter);

// Request logging (dev)
if (process.env.NODE_ENV === 'development') {
  app.use((req, res, next) => {
    console.log(`${req.method} ${req.originalUrl}`);
    next();
  });
}

// Health check
app.get('/health', (req, res) => {
  res.json({
    success: true,
    message: 'Branch server is healthy',
    data: {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    },
  });
});

// Routes
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/catalogue', catalogueRoutes);
app.use('/api/v1/customers', customerRoutes);
app.use('/api/v1/orders', orderRoutes);
app.use('/api/v1/walkins', walkinRoutes);
app.use('/api/v1/repairs', repairRoutes);
app.use('/api/v1/places', placesRoutes);
app.use('/api/v1/quotations', quotationRoutes);
app.use('/api/v1/invoices', invoiceRoutes);
app.use('/api/v1/receipt-vouchers', receiptVoucherRoutes);
app.use('/api/v1/payment-vouchers', paymentVoucherRoutes);
app.use('/api/v1/loan-applications', loanApplicationRoutes);
app.use('/api/v1/loan-providers', loanProviderRoutes);
app.use('/api/v1/notifications', notificationRoutes);
app.use('/api/v1/branch-users', branchUserRoutes);
app.use('/api/v1/dashboard', dashboardRoutes);
app.use('/api/v1/checklists', checklistRoutes);

// 404
app.use((req, res) => {
  res.status(404).json(
    formatErrorResponse({
      code: ErrorCodes.ROUTE_NOT_FOUND,
      message: `Route ${req.method} ${req.originalUrl} not found`,
    })
  );
});

// Global error handler
app.use(errorHandler);

module.exports = app;
