# OIJD Cotisations

1. Console Firebase (avec inforoijd@gmail.com) : créer un projet et une application Web.
2. Authentication : activer le fournisseur Google. Ajouter votre domaine dans « Domaines autorisés ».
3. Firestore : créer la base en mode production.
4. Copier `.env.local.example` vers `.env.local` et remplir les 4 valeurs.
5. `npm install` puis `npm run dev`
6. Publier les règles : `npx firebase-tools login` puis `npx firebase-tools deploy --only firestore:rules --project VOTRE_ID`

Ajouter un autre dirigeant : avec la console Firestore, créer le document `admins/son.adresse@gmail.com`.

Sécurité : activer la validation en deux étapes sur inforoijd@gmail.com.
