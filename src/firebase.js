import { initializeApp } from "firebase/app";
import { getStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: "AIzaSyAqlQaa8MLZgsixRtJc-vyoGzhiudHdwQI",
  authDomain: "cloud-solana.firebaseapp.com",
  projectId: "cloud-solana",
  storageBucket: "cloud-solana.firebasestorage.app",
  messagingSenderId: "560577317432",
  appId: "1:560577317432:web:b87dab5db4d90f36bff4cd",
  measurementId: "G-SYJSJBYHKY",
};

const app = initializeApp(firebaseConfig);
export const storage = getStorage(app);
