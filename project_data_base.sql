CREATE DATABASE IF NOT EXISTS farm_rental_db;

USE farm_rental_db;
drop table users;
drop table equipment;

CREATE DATABASE IF NOT EXISTS farm_rental_db;
USE farm_rental_db;

CREATE DATABASE IF NOT EXISTS farm_rental_db;
USE farm_rental_db;

CREATE TABLE users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    phone VARCHAR(15) NOT NULL,
    email VARCHAR(100) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    district VARCHAR(100),
    taluk VARCHAR(100),
    village VARCHAR(100),
    user_type ENUM('farmer', 'owner') NOT NULL,
    reset_token VARCHAR(255) DEFAULT NULL,
    reset_token_expiry DATETIME DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

USE farm_rental_db;

CREATE TABLE equipment (
    id INT AUTO_INCREMENT PRIMARY KEY,
    owner_id INT NOT NULL,
    name VARCHAR(150) NOT NULL,
    category VARCHAR(100) NOT NULL,
    price_per_day DECIMAL(10,2) NOT NULL,
    availability ENUM('Available', 'Not Available') DEFAULT 'Available',
    operator_facility ENUM('With Operator', 'Without Operator') DEFAULT 'Without Operator',
    description TEXT,
    image_path VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
);

USE farm_rental_db;
ALTER TABLE equipment DROP COLUMN description;

USE farm_rental_db;

ALTER TABLE equipment ADD COLUMN latitude DECIMAL(10,8) DEFAULT NULL;
ALTER TABLE equipment ADD COLUMN longitude DECIMAL(11,8) DEFAULT NULL;

CREATE TABLE rental_requests (
    id INT AUTO_INCREMENT PRIMARY KEY,
    equipment_id INT NOT NULL,
    farmer_id INT NOT NULL,
    status ENUM('pending', 'approved', 'rejected') DEFAULT 'pending',
    requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (equipment_id) REFERENCES equipment(id) ON DELETE CASCADE,
    FOREIGN KEY (farmer_id) REFERENCES users(id) ON DELETE CASCADE
);

USE farm_rental_db;

CREATE TABLE notifications (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    message VARCHAR(255) NOT NULL,
    is_read TINYINT(1) DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
DESCRIBE notifications;

