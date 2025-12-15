const express = require('express');
const session = require('express-session');
const mysql = require('mysql2');
const path = require('path');
const bcrypt = require('bcrypt');
const multer = require('multer'); // Importante: Importar al inicio
require('dotenv').config();

const app = express();

// ==========================================
// 1. CONFIGURACIÓN DE CARGA DE ARCHIVOS (MULTER)
// ==========================================
// Se define ANTES de las rutas para evitar el error "upload is not defined"
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        // Asegúrate de crear la carpeta 'public/uploads' manualmente si no existe
        cb(null, 'public/uploads/');
    },
    filename: (req, file, cb) => {
        // Nombre único con fecha para no sobrescribir archivos
        cb(null, Date.now() + '-' + file.originalname);
    }
});
const upload = multer({ storage: storage });

// ==========================================
// 2. CONFIGURACIONES DEL SERVIDOR
// ==========================================
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public'))); // Sirve HTML, CSS e Imágenes

app.use(session({
    secret: process.env.SESSION_SECRET || 'clave_super_secreta_lifelink',
    resave: false,
    saveUninitialized: false
}));

// ==========================================
// 3. CONEXIÓN A BASE DE DATOS
// ==========================================
const db = mysql.createConnection({
    host: '127.0.0.1',      // <--- IMPORTANTE: Usamos IP directa para evitar bugs de Windows
    user: 'root',
    password: 'apolitobb',  // <--- TU CONTRASEÑA
    database: 'gestion_organos',
    timezone: '-08:00'
});

db.connect(err => {
    if (err) {
        console.error('❌ ERROR FATAL DE CONEXIÓN A BD:', err.code);
        console.error('👉 Verifica que XAMPP/MySQL esté encendido y la contraseña sea correcta.');
    } else {
        console.log('✅ Base de Datos Conectada Exitosamente (127.0.0.1)');
    }
});

// ==========================================
// 4. RUTAS DE AUTENTICACIÓN
// ==========================================

// Página de Inicio (Login)
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// Procesar Login
app.post('/login', async (req, res) => {
    const { username, password, remember } = req.body;
    try {
        const [users] = await db.promise().query('SELECT * FROM usuarios WHERE username = ?', [username]);
        
        if (users.length === 0) {
            return res.send('<script>alert("Usuario no encontrado"); window.location.href="/";</script>');
        }

        const match = await bcrypt.compare(password, users[0].password_hash);
        
        if (match) {
            req.session.user = users[0];
            // Lógica de "Recordarme"
            if (remember === 'on') req.session.cookie.maxAge = 30 * 24 * 60 * 60 * 1000; // 30 días
            else req.session.cookie.expires = false;
            
            res.redirect('/dashboard');
        } else {
            res.send('<script>alert("Contraseña incorrecta"); window.location.href="/";</script>');
        }
    } catch (e) {
        console.error(e);
        res.send('Error en el servidor');
    }
});

// Procesar Registro
app.post('/registro', async (req, res) => {
    const { username, password, rol } = req.body;
    try {
        const hash = await bcrypt.hash(password, 10);
        // Usamos el username también como nombre_completo por defecto
        await db.promise().query(
            'INSERT INTO usuarios (nombre_completo, username, password_hash, rol) VALUES (?, ?, ?, ?)', 
            [username, username, hash, rol]
        );
        res.send('<script>alert("Registro exitoso. Por favor inicia sesión."); window.location.href="/";</script>');
    } catch (e) {
        console.error(e);
        res.send('<script>alert("Error: El usuario ya existe"); window.location.href="/registro.html";</script>');
    }
});

// Cerrar Sesión
app.get('/logout', (req, res) => {
    req.session.destroy();
    res.redirect('/');
});

// API: Datos de Sesión (Para mostrar el nombre en el dashboard)
app.get('/api/session', (req, res) => {
    if (!req.session.user) return res.status(401).json({ error: 'No autorizado' });
    res.json(req.session.user);
});


// ==========================================
// 5. MÓDULO DASHBOARD
// ==========================================
app.get('/dashboard', (req, res) => {
    if (!req.session.user) return res.redirect('/');
    res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});


// ==========================================
// 6. MÓDULO RECEPTORES (PACIENTES)
// ==========================================

// Vista HTML
app.get('/receptores', (req, res) => {
    if (!req.session.user) return res.redirect('/');
    res.sendFile(path.join(__dirname, 'public', 'receptores.html'));
});

// API: Guardar Receptor (Usa 'upload' para el PDF)
app.post('/api/receptores', upload.single('historial'), (req, res) => {
    const { nombre, edad, sangre, organo, urgencia, hla } = req.body;
    const historialPath = req.file ? `/uploads/${req.file.filename}` : null;

    const query = `INSERT INTO receptores (nombre_completo, edad, tipo_sangre, organo_requerido, nivel_urgencia, hla_compatibilidad, historial_pdf) VALUES (?, ?, ?, ?, ?, ?, ?)`;

    db.query(query, [nombre, edad, sangre, organo, urgencia, hla, historialPath], (err) => {
        if (err) return res.status(500).json({ error: 'Error BD' });
        res.json({ message: 'Guardado' });
    });
});

// API: Listar Receptores en Espera
app.get('/api/receptores-list', (req, res) => {
    // Ordenamos por urgencia (DESC) para que los críticos salgan primero
    db.query("SELECT * FROM receptores WHERE estado = 'en_espera' ORDER BY nivel_urgencia DESC", (err, results) => {
        if (err) return res.status(500).json([]);
        res.json(results);
    });
});


// ==========================================
// 7. MÓDULO DONANTES (ÓRGANOS)
// ==========================================

// Vista HTML
app.get('/donantes', (req, res) => {
    if (!req.session.user) return res.redirect('/');
    res.sendFile(path.join(__dirname, 'public', 'donantes.html'));
});

// API: Registrar Órgano
app.post('/api/organos', (req, res) => {
    const { organo, sangre, hla, ubicacion, donante } = req.body;
    const query = `INSERT INTO organos (organo_tipo, tipo_sangre, hla_datos, ubicacion, donante_info) VALUES (?, ?, ?, ?, ?)`;

    db.query(query, [organo, sangre, hla, ubicacion, donante], (err) => {
        if (err) return res.status(500).json({ error: 'Error BD' });
        res.json({ message: 'Órgano registrado' });
    });
});

// API: Listar Órganos Disponibles
app.get('/api/organos-list', (req, res) => {
    db.query("SELECT * FROM organos WHERE estado = 'disponible' ORDER BY fecha_disponibilidad DESC", (err, results) => {
        res.json(results);
    });
});


// ==========================================
// 8. MÓDULO MATCHING (ALGORITMO IA)
// ==========================================

// Vista HTML
app.get('/matching', (req, res) => {
    if (!req.session.user) return res.redirect('/');
    res.sendFile(path.join(__dirname, 'public', 'matching.html'));
});

// API: Calcular Candidatos para un Órgano específico
app.get('/api/matching/candidatos/:organoId', async (req, res) => {
    try {
        // 1. Obtener datos del Órgano
        const [organos] = await db.promise().query("SELECT * FROM organos WHERE id = ?", [req.params.organoId]);
        const organo = organos[0];

        // 2. Obtener Pacientes que necesitan ese órgano y están en espera
        const [pacientes] = await db.promise().query(
            "SELECT * FROM receptores WHERE organo_requerido = ? AND estado = 'en_espera'", 
            [organo.organo_tipo]
        );

        // 3. ALGORITMO DE COMPATIBILIDAD
        let candidatos = pacientes.map(p => {
            let score = 0;
            let compatible = false;

            // Regla de Sangre (Exacta o Donante Universal O-)
            if (p.tipo_sangre === organo.tipo_sangre) {
                compatible = true;
                score += 30;
            } else if (organo.tipo_sangre === 'O-') {
                compatible = true;
                score += 10;
            }

            // Regla de Urgencia
            score += (p.nivel_urgencia * 20); // Máx 100 pts

            // Regla HLA (Simulación de coincidencia de texto)
            if (p.hla_compatibilidad && organo.hla_datos) {
                const hlaP = p.hla_compatibilidad.split(',');
                const hlaO = organo.hla_datos.split(',');
                const coincidencias = hlaP.filter(h => organo.hla_datos.includes(h.trim())).length;
                score += (coincidencias * 15);
            }

            return { ...p, score, compatible };
        });

        // 4. Filtrar y Ordenar
        candidatos = candidatos.filter(c => c.compatible).sort((a, b) => b.score - a.score);

        res.json({ organo, candidatos });

    } catch (e) { console.error(e); res.status(500).json({error: 'Error algoritmo'}); }
});

// API: Confirmar Trasplante (Transacción CORREGIDA)
app.post('/api/matching/confirmar', async (req, res) => {
    const { organoId, receptorId } = req.body;
    
    // Obtenemos el wrapper de promesas de la conexión actual
    const conn = db.promise();

    try {
        await conn.beginTransaction(); // Iniciar transacción

        // 1. Actualizar Órgano
        await conn.query("UPDATE organos SET estado = 'asignado' WHERE id = ?", [organoId]);

        // 2. Actualizar Receptor
        await conn.query("UPDATE receptores SET estado = 'asignado' WHERE id = ?", [receptorId]);

        // 3. Guardar en Historial
        // Asegúrate de que la tabla 'asignaciones' exista en tu BD
        await conn.query("INSERT INTO asignaciones (organo_id, receptor_id, estado_final) VALUES (?, ?, 'Exitoso')", [organoId, receptorId]);

        await conn.commit(); // Confirmar cambios
        console.log("✅ Trasplante confirmado exitosamente");
        res.json({ success: true });

    } catch (e) {
        await conn.rollback(); // Deshacer cambios si falla
        console.error("❌ Error en transacción:", e);
        res.status(500).json({ error: 'Error transacción' });
    }
});


// ==========================================
// 9. MÓDULO TRANSACCIONES (HISTORIAL)
// ==========================================

// Vista HTML
app.get('/transacciones', (req, res) => {
    if (!req.session.user) return res.redirect('/');
    res.sendFile(path.join(__dirname, 'public', 'transacciones.html'));
});

// API: Listar Historial Completo (Con JOINs para traer nombres)
app.get('/api/transacciones-list', (req, res) => {
    const query = `
        SELECT a.id, a.fecha_asignacion, a.estado_final,
               r.nombre_completo as receptor, r.tipo_sangre,
               o.organo_tipo, o.ubicacion, o.donante_info
        FROM asignaciones a
        JOIN receptores r ON a.receptor_id = r.id
        JOIN organos o ON a.organo_id = o.id
        ORDER BY a.fecha_asignacion DESC
    `;

    db.query(query, (err, results) => {
        if (err) return res.status(500).json([]);
        res.json(results);
    });
});


// ==========================================
// INICIAR SERVIDOR
// ==========================================
const PORT = 3000;
app.listen(PORT, () => {
    console.log(`🚀 SERVIDOR LIFELINK CORRIENDO EN: http://localhost:${PORT}`);
});