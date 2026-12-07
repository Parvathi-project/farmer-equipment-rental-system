const db = require('../config/db');

exports.getMyProfile = async (req, res) => {
  try {
    const [rows] = await db.query(
      'SELECT id, name, phone, email, district, taluk, village, user_type FROM users WHERE id = ?',
      [req.user.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'User not found' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.addEquipment = async (req, res) => {
  try {
    const owner_id = req.user.id;
    const { name, category, price_per_day, availability, operator_facility, description } = req.body;

    if (!name || !category || !price_per_day) {
      return res.status(400).json({ error: 'Name, category, and price are required' });
    }

    const image_path = req.file ? '/uploads/equipment/' + req.file.filename : null;

    const [result] = await db.query(
      `INSERT INTO equipment (owner_id, name, category, price_per_day, availability, operator_facility, description, image_path)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [owner_id, name, category, price_per_day, availability || 'Available', operator_facility || 'Without Operator', description || null, image_path]
    );

    res.status(201).json({ message: 'Equipment added successfully', equipmentId: result.insertId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.getMyEquipment = async (req, res) => {
  try {
    const [rows] = await db.query(
      'SELECT * FROM equipment WHERE owner_id = ? ORDER BY created_at DESC',
      [req.user.id]
    );

    const total = rows.length;
    const available = rows.filter(item => item.availability === 'Available').length;
    const unavailable = rows.filter(item => item.availability === 'Not Available').length;

    res.json({ equipment: rows, stats: { total, available, unavailable } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.getAllEquipment = async (req, res) => {
  try {
    const [farmerRows] = await db.query('SELECT district FROM users WHERE id = ?', [req.user.id]);
    const farmerDistrict = farmerRows[0] ? farmerRows[0].district : null;

    const [rows] = await db.query(
      `SELECT e.*, u.name AS owner_name, u.phone AS owner_phone, u.district AS owner_district
       FROM equipment e
       JOIN users u ON e.owner_id = u.id
       WHERE e.availability = 'Available' AND u.district = ?
       ORDER BY e.created_at DESC`,
      [farmerDistrict]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.toggleAvailability = async (req, res) => {
  try {
    const { id } = req.params;
    const [rows] = await db.query('SELECT * FROM equipment WHERE id = ? AND owner_id = ?', [id, req.user.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Equipment not found' });

    const newStatus = rows[0].availability === 'Available' ? 'Not Available' : 'Available';
    await db.query('UPDATE equipment SET availability = ? WHERE id = ?', [newStatus, id]);
    res.json({ message: 'Availability updated', availability: newStatus });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.deleteEquipment = async (req, res) => {
  try {
    const { id } = req.params;
    const [result] = await db.query('DELETE FROM equipment WHERE id = ? AND owner_id = ?', [id, req.user.id]);
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Equipment not found' });
    res.json({ message: 'Equipment deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};