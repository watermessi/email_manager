-- Internal staff email schema (MySQL 8+).
CREATE DATABASE IF NOT EXISTS staff_mail CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE staff_mail;

CREATE TABLE IF NOT EXISTS departments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  description VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  department_id BIGINT UNSIGNED NULL,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin', 'staff') NOT NULL DEFAULT 'staff',
  title VARCHAR(120) NULL,
  phone VARCHAR(40) NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  account_status ENUM('active', 'suspended', 'deactivated') NOT NULL DEFAULT 'active',
  last_active_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_users_department FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
  INDEX idx_users_active (is_active, last_active_at),
  INDEX idx_users_status (account_status, last_active_at)
);

CREATE TABLE IF NOT EXISTS emails (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sender_id BIGINT UNSIGNED NOT NULL,
  in_reply_to BIGINT UNSIGNED NULL,
  subject VARCHAR(255) NOT NULL DEFAULT '',
  body LONGTEXT NOT NULL,
  -- These fields preserve recipient selections while a draft is still being edited.
  draft_to TEXT NULL,
  draft_cc TEXT NULL,
  draft_department_ids JSON NULL,
  draft_company_wide BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_emails_sender FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_emails_reply FOREIGN KEY (in_reply_to) REFERENCES emails(id) ON DELETE SET NULL,
  INDEX idx_emails_sender_date (sender_id, created_at),
  FULLTEXT INDEX idx_emails_search (subject, body)
);

-- One row per user's view of a message. The sender has a "sender" row,
-- while each To/CC recipient has their own independent read/star/trash state.
CREATE TABLE IF NOT EXISTS email_recipients (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  email_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  recipient_type ENUM('sender', 'to', 'cc') NOT NULL,
  folder ENUM('inbox', 'sent', 'drafts', 'trash') NOT NULL,
  previous_folder ENUM('inbox', 'sent', 'drafts') NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  is_starred BOOLEAN NOT NULL DEFAULT FALSE,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_recipient_email FOREIGN KEY (email_id) REFERENCES emails(id) ON DELETE CASCADE,
  CONSTRAINT fk_recipient_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE KEY uq_email_user (email_id, user_id),
  INDEX idx_recipient_folder (user_id, folder, is_read, is_deleted),
  INDEX idx_recipient_starred (user_id, is_starred)
);

CREATE TABLE IF NOT EXISTS attachments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  email_id BIGINT UNSIGNED NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(150) NOT NULL,
  size_bytes BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_attachment_email FOREIGN KEY (email_id) REFERENCES emails(id) ON DELETE CASCADE,
  INDEX idx_attachments_email (email_id)
);
