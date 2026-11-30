// Публичный веб-конфиг Firebase. Это не секрет: доступ к данным защищают правила Firestore.
export const firebaseConfig = {
  apiKey: "AIzaSyCIucRLU7fbExqhCRKsdH53JJIXLx0T1ts",
  authDomain: "piknikmeatmanager.firebaseapp.com",
  projectId: "piknikmeatmanager",
  storageBucket: "piknikmeatmanager.firebasestorage.app",
  messagingSenderId: "533321485642",
  appId: "1:533321485642:web:a901af72746c57d5b805b3"
};
// Отдельная база Firestore только для столовой (не пересекается с другими приложениями проекта)
export const DB_ID = "stolovaya";
