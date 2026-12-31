import de from './de'

// Share neutral strings (including country names) and explicitly translate direct address.
export default {
  ...de,
  'Could not verify the password':
    'Das Passwort konnte nicht überprüft werden. Bitte versuche es erneut.',
  'Upload a file or drag and drop': 'Lade eine Datei hoch oder ziehe sie per Drag & Drop hierher',
  'Select a country': 'Wähle ein Land',
  'Your answer goes here': 'Deine Antwort gehört hierhin',
  'Choose up to {{max}} choices': 'Wähle bis zu {{max}} Auswahlmöglichkeiten',
  'Choose at least {{min}} choices': 'Wähle mindestens {{min}} Auswahlmöglichkeiten',
  'Choose {{max}} choices': 'Wähle {{max}} Auswahlmöglichkeiten',
  'Choose between {{min}} to {{max}} choices':
    'Wähle zwischen {{min}} und {{max}} Auswahlmöglichkeiten',
  'Draw your signature above': 'Zeichne deine Unterschrift oben',
  'Hit Shift ⇧ + Enter ↵ for new line': 'Drücke Shift ⇧ + Enter ↵ für eine neue Zeile',
  'Thanks for completing this form. Now create your own form.':
    'Danke, dass du dieses Formular ausgefüllt hast. Erstelle jetzt dein eigenes Formular.',
  'Create a heyform': 'Erstelle ein HeyForm',
  'If you have any questions, please contact us.': 'Wenn du Fragen hast, kontaktiere uns bitte.',
  'Type your answer': 'Gib deine Antwort ein',
  'Your credit card will be charged': 'Deine Kreditkarte wird belastet',
  'Please enter a valid mobile phone number': 'Bitte gib eine gültige Handynummer ein',
  'Please enter a valid email address': 'Bitte gib eine gültige E-Mail-Adresse ein',
  'Please enter a valid url': 'Bitte gib eine gültige URL ein',
  "This URL isn't valid, should start with the scheme (http, https)":
    'Gib eine gültige URL ein, die mit http:// oder https:// beginnt',
  'Please choose you choice': 'Bitte wähle eine Option aus',
  'Please enter a valid date': 'Bitte gib ein gültiges Datum ein',
  'Please enter first name': 'Bitte gib den Vornamen ein',
  'Please enter last name': 'Bitte gib den Nachnamen ein',
  'Please enter address1': 'Bitte gib Adresse1 ein',
  'Please enter city': 'Bitte gib die Stadt ein',
  'Please enter state': 'Bitte gib den Staat ein',
  'Please enter zip': 'Bitte gib die PLZ ein',
  'Please select country': 'Bitte wähle ein Land',
  'This field must contain valid matrix selections': 'Wähle gültige Optionen in der Matrix aus'
} satisfies typeof de
