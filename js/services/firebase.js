/**
 * Inicialización aislada de Firebase App, Auth y Firestore con caché offline.
 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {
    initializeFirestore,
    persistentLocalCache,
    persistentMultipleTabManager
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { FIREBASE_CONFIG } from "../core/config.js";

let app = null;
let auth = null;
let db = null;
let firebaseDisponible = false;

try {
    app = initializeApp(FIREBASE_CONFIG);
    auth = getAuth(app);
    db = initializeFirestore(app, {
        localCache: persistentLocalCache({
            tabManager: persistentMultipleTabManager()
        })
    });
    firebaseDisponible = true;
} catch (error) {
    console.error("Error inicializando Firebase:", error);
}

export { app, auth, db, firebaseDisponible };