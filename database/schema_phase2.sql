CREATE TABLE users (
  id CHAR(36) PRIMARY KEY,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL, -- argon2id atau bcrypt
  display_name VARCHAR(100) NOT NULL,
  is_pause_mode BOOLEAN DEFAULT FALSE,
  active_pause_session_id CHAR(36) NULL,
  pause_started_date DATE NULL,
  last_applied_pause_id CHAR(36) NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE user_preferences (
  user_id CHAR(36) PRIMARY KEY,
  calc_method VARCHAR(50) DEFAULT 'KEMENAG_RI',
  timezone VARCHAR(64) DEFAULT 'Asia/Jakarta',
  city_name VARCHAR(100) NULL,
  city_center_lat DECIMAL(9, 6) NULL,
  city_center_lng DECIMAL(9, 6) NULL,
  prayer_adjustments_json JSON NULL,
  adhan_enabled_prayers_json JSON NULL,
  adhan_sound ENUM('default', 'adhan_short', 'silent_vibrate') DEFAULT 'default',
  theme ENUM('light', 'sepia', 'dark') DEFAULT 'light',
  arabic_font_scale DECIMAL(3, 2) DEFAULT 1.00,
  hifz_scope_json JSON NULL,
  daily_new_limit INT DEFAULT 5,
  daily_target_questions INT DEFAULT 5,
  micro_quiz_enabled BOOLEAN DEFAULT TRUE,
  micro_quiz_prayers_json JSON NULL,
  micro_quiz_timing ENUM('before', 'after') DEFAULT 'after',
  micro_quiz_offset_minutes INT DEFAULT 10,
  updated_at DATETIME NOT NULL,
  server_updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE hifz_progress (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  verse_key VARCHAR(10) NOT NULL,
  status ENUM('new', 'learning', 'review', 'weak') DEFAULT 'new',
  ease_factor DECIMAL(4, 2) DEFAULT 2.50,
  interval_days INT DEFAULT 0,
  repetitions INT DEFAULT 0,
  lapse_count INT DEFAULT 0,
  introduced_date DATE NULL,
  next_review_date DATE NULL,
  last_reviewed_date DATE NULL,
  last_applied_pause_id CHAR(36) NULL,
  updated_at DATETIME NOT NULL,
  server_updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_user_verse (user_id, verse_key),
  INDEX idx_due_review (user_id, next_review_date),
  INDEX idx_server_pull (user_id, server_updated_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE quiz_logs (
  client_event_id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  verse_key VARCHAR(10) NOT NULL,
  mode ENUM('mcq', 'ordering', 'cloze', 'audio') NOT NULL,
  is_correct BOOLEAN NOT NULL,
  hint_used BOOLEAN DEFAULT FALSE,
  is_due_review BOOLEAN DEFAULT TRUE,
  quality TINYINT NOT NULL,
  response_time_ms INT NOT NULL,
  answered_at DATETIME NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  server_updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_user_answered (user_id, answered_at),
  INDEX idx_server_pull (user_id, server_updated_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE mutasyabihat_pairs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  source_verse_key VARCHAR(10) NOT NULL,
  similar_verse_key VARCHAR(10) NOT NULL,
  similarity_note VARCHAR(255) NULL,
  verified_by VARCHAR(100) NULL,
  -- Relasi berarah; jika simetris, sisipkan kedua arah secara eksplisit
  UNIQUE KEY uk_pair (source_verse_key, similar_verse_key),
  INDEX idx_source (source_verse_key)
);

CREATE TABLE books (
  book_id VARCHAR(64) PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  title_arabic VARCHAR(255) NULL,
  category ENUM('fiqih', 'hadits', 'aqidah', 'tafsir', 'tasawuf') NOT NULL,
  author VARCHAR(150) NOT NULL,
  description TEXT NULL,
  total_pages INT DEFAULT 0,
  version VARCHAR(32) NOT NULL DEFAULT '1.0.0',
  size_bytes INT UNSIGNED NOT NULL DEFAULT 0,
  sha256 CHAR(64) NOT NULL,
  license VARCHAR(100) NOT NULL,
  content_url VARCHAR(512) NOT NULL,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE user_annotations (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  annotation_type ENUM('bookmark', 'highlight') NOT NULL,
  target_type ENUM('quran', 'book') NOT NULL,
  target_id VARCHAR(128) NOT NULL, -- quran: verse_key; book: BookContent.id
  page_number INT NULL,
  start_offset INT NULL,
  end_offset INT NULL,
  quote_text TEXT NULL,
  color VARCHAR(16) NULL,
  note TEXT NULL,
  deleted_at DATETIME NULL,        -- tombstone soft delete
  updated_at DATETIME NOT NULL,
  server_updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_user_annotations (user_id, target_type),
  INDEX idx_server_pull (user_id, server_updated_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
