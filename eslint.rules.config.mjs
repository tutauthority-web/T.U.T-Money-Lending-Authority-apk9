import firebaseRules from '@firebase/eslint-plugin-security-rules';

export default [
  {
    files: ['DRAFT_firestore.rules', 'firestore.rules'],
    ...firebaseRules.configs['flat/recommended']
  }
];
