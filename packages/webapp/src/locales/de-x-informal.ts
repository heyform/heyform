import de from './de.json'

// Reuse neutral German text, but translate direct address explicitly rather than replacing
// pronouns at runtime. Spreads at each level keep all keys and plurals of the base catalog.
export default {
  ...de,
  components: {
    ...de.components,
    error: {
      ...de.components.error,
      message:
        'Nimm dir einen Moment Zeit und versuche es erneut. Wenn der Fehler weiterhin besteht, kontaktiere uns bitte.'
    }
  },
  login: {
    ...de.login,
    subHeadline: 'Melde dich bei deinem Konto an oder <a>erstelle ein Konto</a>',
    socialLoginFailed:
      'Die Anmeldung ist fehlgeschlagen. Bitte versuche es erneut oder nutze eine andere Anmeldemethode.',
    socialLoginPasswordAccount:
      'Für diese E-Mail-Adresse gibt es bereits ein Konto mit Passwort. Melde dich mit dem Passwort an oder <a>setze es zurück</a>, wenn du es nicht kennst.'
  },
  signUp: {
    ...de.signUp,
    haveAccount: 'Hast du bereits ein Konto? <a>Anmelden</a>.'
  },
  forgotPassword: {
    ...de.forgotPassword,
    subHeadline: 'Wir senden dir eine E-Mail mit einem Bestätigungscode'
  },
  resetPassword: {
    ...de.resetPassword,
    subHeadline:
      'Wir haben dir eine E-Mail mit einem 6-stelligen Bestätigungscode gesendet. Bitte überprüfe dein Postfach unter {{email}}.'
  },
  verifyEmail: {
    ...de.verifyEmail,
    subHeadline:
      'Wir haben dir eine E-Mail mit einem 6-stelligen Verifizierungscode gesendet. Bitte überprüfe dein Postfach unter {{email}}.',
    resend: 'Hast du den Code nicht erhalten? <button>Erneut senden</button>',
    resendLabel: 'Hast du den Code nicht erhalten?',
    resendCooldown: 'Du kannst in {{seconds}} s einen neuen Code anfordern.'
  },
  oauth: {
    ...de.oauth,
    subHeadline:
      'Verwende {{name}}, um HeyForm mit deinen Lieblings-Apps wie Chat, E-Mail oder SMS zu integrieren.',
    scopes: [
      'Arbeitsbereich lesen',
      'Daten über alle Arbeitsbereiche in deinem HeyForm-Konto abrufen',
      'Projekt lesen',
      'Daten über alle Projekte in deinem HeyForm-Arbeitsbereich abrufen',
      'Formular lesen',
      'Daten über alle Formulare in deinem HeyForm-Projekt abrufen',
      'Eingaben lesen',
      'Gesammelte Formulareingaben abrufen',
      'Konten lesen',
      'Abrufen deiner HeyForm-Kontoinformationen'
    ]
  },
  workspace: {
    ...de.workspace,
    noAccess: 'Du hast keinen Zugriff auf diesen Arbeitsbereich.',
    appearance: {
      ...de.workspace.appearance,
      description: 'Passe das Erscheinungsbild von HeyForm auf diesem Gerät an.'
    },
    sidebar: {
      ...de.workspace.sidebar,
      noProjects:
        'Du kannst den Arbeitsbereichsbesitzer bitten, dich zu einem Projekt hinzuzufügen, oder ein neues Projekt erstellen.',
      logoutConfirm: {
        ...de.workspace.sidebar.logoutConfirm,
        description: 'Du musst dich erneut anmelden, um auf deine Arbeitsbereiche zuzugreifen.'
      }
    },
    creation: {
      ...de.workspace.creation,
      subHeadline:
        'Arbeitsbereiche sind gemeinsame Umgebungen, in denen Mitglieder zusammenarbeiten können. Nach der Erstellung eines Arbeitsbereichs kannst du andere einladen, beizutreten.'
    },
    invitation: {
      ...de.workspace.invitation,
      headline:
        'Du wurdest eingeladen, dem Arbeitsbereich von <span1>{{owner}}</span1> beizutreten: <span2>{{name}}</span2>',
      subHeadline: 'Tritt dem Arbeitsbereich bei und beginne noch heute mit der Zusammenarbeit!'
    }
  },
  dashboard: {
    ...de.dashboard,
    pickTemplate: 'Wähle einfach eine Vorlage oder beginne von Grund auf neu.',
    search: {
      ...de.dashboard.search,
      selectProject: 'Erstelle ein Formular im Projekt'
    }
  },
  aiErrors: {
    ...de.aiErrors,
    unreadableKey:
      'Der gespeicherte Schlüssel des KI-Anbieters ist nicht lesbar. Gib ihn erneut ein.',
    invalidBaseUrl: 'Gib eine gültige Basis-URL ein',
    chooseModel: 'Wähle zuerst ein KI-Modell in den Einstellungen des Arbeitsbereichs aus',
    modelUnavailable: 'Dieses Modell ist nicht mehr verfügbar. Wähle ein anderes aus.',
    connectProvider: 'Verbinde zuerst diesen KI-Anbieter',
    photosUnavailable: 'Unsplash kann gerade nicht durchsucht werden. Versuche es später erneut.',
    imageRefused: '{{model}} hat dieses Bild abgelehnt. Beschreibe es anders.',
    imageFailed: '{{model}} hat einen Fehler zurückgegeben. Versuche es später erneut.',
    imageLimit:
      'Pro Antwort sind bis zu {{max}} Bilder möglich. Bitte in einer neuen Nachricht um weitere.',
    imageNotSaved: 'Das Bild kann nicht gespeichert werden. Versuche es später erneut.',
    chatFull: 'Dieser Chat ist voll. Starte einen neuen Chat.',
    tooLong:
      'Das ist mehr, als das Modell auf einmal lesen kann. Starte einen neuen Chat oder wähle ein Modell, das mehr lesen kann.',
    retryModel:
      '{{model}} hat einen Fehler zurückgegeben. Versuche es erneut oder wähle ein anderes Modell.',
    settingsForbidden:
      'Du hast keine Berechtigung, die Einstellungen des Arbeitsbereichs zu ändern',
    replyLimit: 'Diese Antwort hat ihr Limit erreicht. Sende eine neue Nachricht, um fortzufahren.'
  },
  agent: {
    ...de.agent,
    noChats: 'Hier erscheinen deine Chats. Nur du kannst sie sehen.',
    headline: 'Was möchtest du wissen?',
    builder: {
      ...de.agent.builder,
      headline: 'Was möchtest du ändern?',
      notSaved:
        'Deine letzten Änderungen sind noch nicht gespeichert. Versuche es gleich noch einmal.'
    },
    notice:
      'Deine Nachrichten und die Daten, die der Agent abruft, werden an den Anbieter des Modells gesendet, das du auswählst. Der Agent kann Fehler machen.',
    files: {
      ...de.agent.files,
      type: 'Diese Datei kann nicht angehängt werden. Verwende Bilder, PDFs, Word-Dokumente (.docx) oder Textdateien.',
      gone: 'Eine angehängte Datei ist nicht mehr verfügbar. Hänge sie erneut an.',
      notReadable:
        'Die angehängten Dateien können gerade nicht gelesen werden. Versuche es später erneut.',
      notSaved: 'Die Datei konnte nicht gespeichert werden. Versuche es später erneut.',
      cannotRead: {
        images:
          '{{model}} kann keine Bilder lesen. Wähle ein anderes Modell oder entferne die Bilder.',
        pdfs: '{{model}} kann keine PDFs lesen. Wähle ein anderes Modell oder entferne die PDFs.'
      }
    },
    noModel: {
      ...de.agent.noModel,
      owner:
        'Verbinde einen KI-Anbieter mit deinem eigenen Schlüssel und wähle in den Einstellungen des Arbeitsbereichs ein Modell.',
      member: 'Bitte den Eigentümer dieses Arbeitsbereichs, in den Einstellungen eines auszuwählen.'
    }
  },
  members: {
    ...de.members,
    you: 'Du',
    remove: {
      ...de.members.remove,
      headline: 'Bist du sicher, dass du {{name}} aus diesem Arbeitsbereich entfernen möchtest?',
      subHeadline:
        'Sobald du bestätigst, hat das Mitglied keinen Zugriff mehr auf die Daten dieses Arbeitsbereichs.'
    },
    transfer: {
      ...de.members.transfer,
      headline: 'Bist du sicher, dass du diesen Arbeitsbereich an {{name}} übertragen möchtest?',
      subHeadline:
        'Sobald du die Übertragung bestätigst, bist du nicht mehr der Eigentümer dieses Arbeitsbereichs.'
    },
    leave: {
      ...de.members.leave,
      headline: 'Bist du sicher, dass du den Arbeitsbereich verlassen möchtest?',
      subHeadline:
        'Sobald du bestätigst, diesen Arbeitsbereich zu verlassen, hast du keinen Zugriff mehr auf dessen Daten.'
    },
    invite: {
      ...de.members.invite,
      subHeadline:
        'Lade deine Teamkollegen per E-Mail in den Arbeitsbereich ein. Die Einladung ist 7 Tage gültig.'
    }
  },
  settings: {
    ...de.settings,
    branding: {
      ...de.settings.branding,
      removeBrandingSubHeadline:
        'Um HeyForm vollständig an deine Marke anzupassen, entferne das HeyForm-Logo im Formularfuß.',
      brandKitSubHeadline:
        'Wende visuelle Elemente deines Arbeitsbereichs nahtlos auf deine Formulare mit dem Marken-Kit an. Lade dein Logo hoch und erstelle ein Thema, das jedes Mitglied in deinem Arbeitsbereich nutzen kann.',
      brandKitPreview: {
        ...de.settings.branding.brandKitPreview,
        title: 'Wie lautet dein Name?',
        description: 'Gib hier deinen Namen ein',
        input: 'Deine Antwort kommt hier hin'
      }
    },
    aiModels: {
      ...de.settings.aiModels,
      legacyNotice:
        'Bis du hier ein Modell für Übersetzungen auswählst, verwenden diese den OpenAI-Schlüssel des Servers (OPENAI_API_KEY). Verbinde einen Anbieter und wähle ein Modell aus, um die Einstellungen des Arbeitsbereichs zu verwenden.',
      description:
        'Verbinde einen KI-Anbieter mit deinem eigenen Schlüssel und wähle dann das Modell für die KI-Funktionen in diesem Arbeitsbereich. Der Anbieter erhält die Inhalte, mit denen diese Funktionen arbeiten.',
      defaultModelsDescription:
        'Wähle das Modell für jede KI-Funktion. Eine Funktion ohne Modell bleibt deaktiviert.',
      noProvider: 'Verbinde zuerst einen Anbieter, um die KI-Funktionen zu aktivieren.',
      apiKeyRequired: 'Gib einen API-Schlüssel ein',
      apiKeyOptional: 'Lass das Feld leer, wenn der Server keinen Schlüssel benötigt.',
      baseUrlRequired: 'Gib die Basis-URL ein'
    },
    connectedAccounts: {
      ...de.settings.connectedAccounts,
      empty:
        'Es sind noch keine Konten verbunden. Verbinde ein Konto in den Integrationen eines Formulars.'
    },
    exportData: {
      ...de.settings.exportData,
      description:
        'Erhalte eine E-Mail mit all deinen Formularen und Einstellungen in einer Datei.',
      button: 'Fordere deine Daten an',
      successTip: 'Sobald der Export fertig ist, erhältst du eine E-Mail mit dem Download-Link.'
    },
    deletion: {
      ...de.settings.deletion,
      description:
        'Das Löschen des Arbeitsbereichs wird alle Formulare und Daten dauerhaft löschen. Gehe vorsichtig vor!',
      tip1: 'Wenn du sicher bist, dass du den Arbeitsbereich <strong>{{name}}</strong> löschen möchtest, fahre bitte unten fort.',
      tip2: 'Beachte, dass dieser Vorgang irreversibel ist und alle mit diesem Arbeitsbereich verknüpften Daten dauerhaft gelöscht werden.',
      tip3: 'Sobald du die Löschung des Arbeitsbereichs bestätigst, kannst du nicht mehr auf die Daten des Arbeitsbereichs zugreifen.',
      code: {
        ...de.settings.deletion.code,
        label: 'Gib den Löschcode ein, der an <strong>{{email}}</strong> gesendet wurde.'
      }
    },
    general: {
      ...de.settings.general,
      pickLogo: 'Wähle ein Logo für deinen Arbeitsbereich aus.'
    },
    form: {
      ...de.settings.form,
      exportImportDescription:
        'Exportiere dieses Formular als JSON-Datei oder importiere eine JSON-Datei, um ein neues Formular zu erstellen.'
    }
  },
  project: {
    ...de.project,
    trash: {
      ...de.project.trash,
      delete: {
        ...de.project.trash.delete,
        headline: 'Bist du sicher, dass du das Formular: {{name}} dauerhaft löschen möchtest?',
        subHeadline:
          'Sobald du die Löschung des Formulars bestätigst, werden alle damit verbundenen Daten dauerhaft entfernt.'
      },
      tip: 'Du kannst jedes Formular, das in den letzten 30 Tagen gelöscht wurde, wiederherstellen. <a>Mehr erfahren <icon /></a>'
    },
    members: {
      ...de.project.members,
      leaveSuccess: 'Du hast das Projekt erfolgreich verlassen'
    },
    creation: {
      ...de.project.creation,
      subHeadline:
        'Projekte sind Untergruppen innerhalb eines Arbeitsbereichs, die es dir ermöglichen, Mitglieder hinzuzufügen, um an Formularen und Integrationen zusammenzuarbeiten.'
    },
    delete: {
      ...de.project.delete,
      tip1: 'Wenn du sicher bist, dass du das Projekt <strong>{{name}}</strong> löschen möchtest, fahre bitte unten fort.',
      tip2: 'Beachte, dass dieser Vorgang unwiderruflich ist und alle mit diesem Projekt verknüpften Daten dauerhaft gelöscht werden.',
      tip3: 'Sobald du die Löschung des Projekts bestätigst, kannst du nicht mehr auf die Projektdaten zugreifen.',
      code: {
        ...de.project.delete.code,
        label: 'Gib den Löschcode ein, der an <strong>{{email}}</strong> gesendet wurde.'
      },
      name: {
        ...de.project.delete.name,
        label: 'Gib zur Bestätigung den Projektnamen <strong>{{name}}</strong> ein.',
        invalid: 'Gib zur Bestätigung genau {{name}} ein.'
      }
    },
    moveto: {
      ...de.project.moveto,
      headline: "Verschiebe '{{name}}' nach"
    }
  },
  form: {
    ...de.form,
    creation: {
      ...de.form.creation,
      scratch: {
        ...de.form.creation.scratch,
        subHeadline: 'Erhalte eine leere Leinwand, um aus verfügbaren Fragetypen zu erstellen'
      },
      template: {
        ...de.form.creation.template,
        headline: 'Wähle eine Vorlage aus',
        subHeadline: 'Wähle aus handgefertigten Vorlagen, um sofort loszulegen'
      }
    },
    submissions: {
      ...de.form.submissions,
      subHeadline: 'Teile das Formular online, um ein breiteres Publikum zu erreichen.'
    },
    integrations: {
      ...de.form.integrations,
      mapFields: {
        ...de.form.integrations.mapFields,
        subHeadline:
          'Ordne die HeyForm-Fragen den {{name}}-Spalten zu. Wenn du eine Spalte in {{name}} änderst, aktualisiere sie bitte auch hier, sonst funktioniert die Integration nicht wie erwartet.',
        leftPlaceholder: 'Wähle eine HeyForm-Frage aus'
      },
      authorization: {
        ...de.form.integrations.authorization,
        subHeadline: 'Bitte autorisiere zunächst HeyForm, auf deine Daten zuzugreifen.'
      },
      telegram: {
        ...de.form.integrations.telegram,
        footer:
          'Füge <a>@HeyForm_bot</a> zu deiner Telegram-Gruppe hinzu und gib <code>/start@HeyForm_bot</code> in der Gruppe ein. Du erhältst dann eine Nachricht mit einer Chat-ID.'
      },
      legacyslack: {
        ...de.form.integrations.legacyslack,
        footer:
          'Erstelle deine <a1>Slack-App</a1>, aktiviere <a2>Eingehende Webhooks</a2> und füge die Webhook-URL hier ein.'
      },
      lark: {
        ...de.form.integrations.lark,
        footer:
          'Füge einen <a>Kundenspezifischen Bot</a> zu deiner Gruppe hinzu und füge dann die Webhook-URL hier ein.'
      },
      email: {
        ...de.form.integrations.email,
        deprecation:
          'Diese Integration ist veraltet. Bitte richte sie stattdessen in den <a>Formulareinstellungen</a> ein.'
      },
      facebookpixel: {
        ...de.form.integrations.facebookpixel,
        footer:
          'Kopiere deine Facebook-Pixel-ID und füge sie hier ein. <a>Wie finde ich meine Pixel-ID</a>?'
      },
      googleanalytics: {
        ...de.form.integrations.googleanalytics,
        footer:
          'Kopiere deinen Google Analytics-Tracking-Code und füge ihn unten ein. <a>Wie finde ich meinen Tracking-Code</a>?'
      },
      googledrive: {
        ...de.form.integrations.googledrive,
        drive: {
          ...de.form.integrations.googledrive.drive,
          headline: 'Wähle ein Laufwerk aus',
          footer:
            'Du kannst dein eigenes Google Drive oder <a>Google Shared Drives</a> auswählen, mit denen du verbunden bist.'
        },
        folder: {
          ...de.form.integrations.googledrive.folder,
          headline: 'Wähle einen Ordner aus',
          footer:
            'Du kannst einen Ordner auswählen, um die von deinem HeyForm hochgeladenen Dateien abzulegen.'
        }
      },
      googlesheets: {
        ...de.form.integrations.googlesheets,
        spreadsheet: 'Wähle eine Tabelle aus',
        worksheet: 'Wähle ein Arbeitsblatt aus'
      },
      osticket: {
        ...de.form.integrations.osticket,
        serverURL: {
          ...de.form.integrations.osticket.serverURL,
          footer:
            'Die Server-URL ist die URL, über die du auf das Frontend des Systems zugreifst. z.B. <span>https://support.domain.com</span>.'
        },
        apiKey: {
          ...de.form.integrations.osticket.apiKey,
          footer:
            'Erstelle ein API-Token, indem du im Admin-Bereich zu <a>Verwalten -> API-Schlüssel</a> gehst und sicherstellst, dass es Berechtigungen zum Erstellen von Tickets hat.'
        }
      },
      mailChimp: {
        ...de.form.integrations.mailChimp,
        audience: {
          ...de.form.integrations.mailChimp.audience,
          placeholder: 'Wähle ein Publikum aus'
        }
      },
      supportPal: {
        ...de.form.integrations.supportPal,
        systemURL: {
          ...de.form.integrations.supportPal.systemURL,
          subHeadline:
            'Die Server-URL ist die URL, mit der du auf das Frontend des Systems zugreifst. z.B. <span>https://support.domain.com</span>.'
        },
        token: {
          ...de.form.integrations.supportPal.token,
          subHeadline:
            'Generiere ein API-Token, indem du im Operator-Panel zu Einstellungen -> Allgemein -> API-Tokens gehst und sicherstellst, dass es Lese- und Schreibzugriff hat.'
        }
      },
      auth: {
        ...de.form.integrations.auth,
        apiKeySaved:
          'Ein Schlüssel ist gespeichert ({{hint}}). Lass das Feld leer, um ihn beizubehalten.',
        connectDescription:
          'Verbinde dein Konto bei {{name}}, damit HeyForm Einsendungen dorthin senden kann.',
        needsReconnect:
          'Verbinde dein Konto bei {{name}} erneut. Bis dahin werden keine Einsendungen dorthin gesendet.',
        accessDenied: 'Der Zugriff auf dein Konto bei {{name}} wurde nicht gewährt.',
        connectFailed: 'Dein Konto bei {{name}} konnte nicht verbunden werden. Versuche es erneut.'
      },
      apps: {
        ...de.form.integrations.apps,
        privatusanalytics: {
          ...de.form.integrations.apps.privatusanalytics,
          description:
            'Sieh, wie viele Personen dein Formular aufrufen und absenden und woher sie kommen. Privatus Analytics verwendet keine Cookies. Besucher müssen daher keinen Cookies zustimmen.',
          settings: {
            ...de.form.integrations.apps.privatusanalytics.settings,
            siteId: {
              ...de.form.integrations.apps.privatusanalytics.settings.siteId,
              description:
                'Kopiere den Wert von data-site aus dem Tracking-Code von Privatus Analytics. Die ID beginnt mit pa_.'
            }
          }
        },
        webhook: {
          ...de.form.integrations.apps.webhook,
          description:
            'Mit der Webhook-Integration kannst du jede Einsendung direkt an eine beliebige URL senden, sobald sie empfangen wurde.'
        }
      }
    },
    share: {
      ...de.form.share,
      unpublishedTip:
        'Dieses Formular enthält unveröffentlichte Änderungen. Bitte veröffentliche die neueste Version, bevor du das Formular teilst.',
      link: {
        ...de.form.share.link,
        qrcode: {
          ...de.form.share.link.qrcode,
          subHeadline:
            'Hier sind einige Optionen, um dein Formular in deine Website zu integrieren.'
        },
        email: {
          ...de.form.share.link.email,
          subject: 'Könntest du dir einen Moment Zeit nehmen, um dieses Hey-Formular auszufüllen?',
          body: 'Wir würden es sehr schätzen, wenn du dieses Formular ausfüllst: {{url}}. Vielen Dank.'
        }
      },
      settings: {
        ...de.form.share.settings,
        subHeadline:
          'Lege fest, wie dein Formular erscheint, wenn du den Link in sozialen Medien teilst.',
        preview: {
          ...de.form.share.settings.preview,
          subHeadline:
            'Du kannst für die <a>Open Graph</a>-Vorschau <button>ein Bild hochladen</button>. Andernfalls übermittelt HeyForm nur Titel und Beschreibung. Die angepasste Vorschau ist nur für veröffentlichte, offene Formulare ohne Passwortschutz verfügbar.',
          uploadTitle: 'Lade dein eigenes Open Graph-Bild hoch'
        }
      },
      embed: {
        ...de.form.share.embed,
        subHeadline: 'Hier sind einige Optionen, um dein Formular in deine Website zu integrieren.',
        code: {
          ...de.form.share.embed.code,
          headline: 'Füge HeyForm zu deiner Website hinzu',
          subHeadline: 'Füge den folgenden Code-Schnipsel in den Body-Bereich deiner Website ein.'
        }
      }
    },
    settings: {
      ...de.form.settings,
      general: {
        ...de.form.settings.general,
        archive: {
          ...de.form.settings.general.archive,
          subHeadline:
            'Deaktiviere das Einreichungsarchiv, wenn HeyForm deine Einreichungen nicht speichern soll.'
        },
        redirect: {
          ...de.form.settings.general.redirect,
          subHeadline:
            'Leite zu einer benutzerdefinierten URL weiter, wenn das Formular eingereicht wird.',
          placeholder: 'Gib hier die Weiterleitungs-URL ein, z.B. https://example.com'
        },
        pseudonymId: {
          ...de.form.settings.general.pseudonymId,
          subHeadline: 'Generiere eine eindeutige Antwort-ID und zeige sie nach dem Absenden an.'
        },
        progressBar: {
          ...de.form.settings.general.progressBar,
          subHeadline:
            'Du kannst den Befragten leicht mitteilen, wie nah sie daran sind, dein Formular abzuschließen.'
        },
        viewQuestions: {
          ...de.form.settings.general.viewQuestions,
          subHeadline:
            'Du kannst es aktivieren, um den Befragten zu ermöglichen, alle Fragen durchzugehen.'
        },
        navigationArrows: {
          ...de.form.settings.general.navigationArrows,
          subHeadline:
            'Du kannst es aktivieren, um den Befragten die Navigation zwischen den Fragen zu ermöglichen.'
        }
      },
      access: {
        ...de.form.settings.access,
        closeForm: {
          ...de.form.settings.access.closeForm,
          subHeadline:
            'Du kannst dieses Formular schließen, um keine neuen Einsendungen mehr zu erhalten und öffentlichen Zugriff auf das Formular zu verhindern.'
        },
        scheduledDate: {
          ...de.form.settings.access.scheduledDate,
          subHeadline:
            'Wenn du Einreichungen innerhalb eines bestimmten Datumsbereichs erhalten möchtest, kannst du hier die Start- und Enddaten festlegen.'
        },
        countdown: {
          ...de.form.settings.access.countdown,
          subHeadline:
            'Du kannst hier eine zulässige Zeit einstellen, wenn du die Einreichung nach Ablauf des Countdowns blockieren möchtest.'
        },
        limitIP: {
          ...de.form.settings.access.limitIP,
          subHeadline:
            'Begrenzt, wie oft dieselbe IP-Adresse oder, wenn du Geräte zählst, dasselbe Gerät in einem Zeitraum einreichen kann.'
        },
        quotaLimit: {
          ...de.form.settings.access.quotaLimit,
          headline: 'Begrenze die Anzahl der Einsendungen',
          subHeadline:
            'Damit kannst du eine spezifische Gesamtanzahl von erlaubten Einsendungen für dein Formular festlegen.'
        },
        closedMessage: {
          ...de.form.settings.access.closedMessage,
          subHeadline:
            'Dies sehen die Empfänger, wenn du das Formular mit einer der obigen Optionen geschlossen hast.'
        }
      },
      translations: {
        ...de.form.settings.translations,
        primaryLanguage: {
          ...de.form.settings.translations.primaryLanguage,
          subHeadline:
            'Wähle die primäre Sprache aus, in der die Befragten dein Formular sehen. Gilt für nicht angepassten Text wie Standardtasten, Validierungsfehler usw.'
        }
      },
      emailNotification: {
        ...de.form.settings.emailNotification,
        self: {
          ...de.form.settings.emailNotification.self,
          subHeadline: 'Erhalte eine E-Mail, wenn jemand dieses Formular ausfüllt.'
        },
        respondent: {
          ...de.form.settings.emailNotification.respondent,
          subHeadline:
            'Sende nach dem Ausfüllen des Formulars eine angepasste Text-E-Mail an die Teilnehmer.'
        },
        recipients: {
          ...de.form.settings.emailNotification.recipients,
          subHeadline:
            'Sende Einsendungen zusätzlich an diese Adressen, auch ohne HeyForm-Konto. Eine Adresse pro Zeile, maximal {{max}}.',
          tooMany: 'Füge höchstens {{max}} Empfänger hinzu'
        },
        skipOwner: {
          ...de.form.settings.emailNotification.skipOwner,
          subHeadline:
            'Überspringt deine eigene Kopie, wenn weitere Empfänger festgelegt sind. Ohne weitere Empfänger erhältst du die E-Mail weiterhin.'
        }
      },
      protection: {
        ...de.form.settings.protection,
        password: {
          ...de.form.settings.protection.password,
          subHeadline: 'Sichere dein Formular mit einem einzigen, leicht zu merkenden Passwort.'
        },
        bot: {
          ...de.form.settings.protection.bot,
          subHeadline: 'Verhindere Bot-Einreichungen, indem du das Captcha aktivierst.'
        },
        antiSpam: {
          ...de.form.settings.protection.antiSpam,
          subHeadline: 'Du kannst es aktivieren, um Spam-Einreichungen zu verhindern.'
        }
      }
    },
    builder: {
      ...de.form.builder,
      sidebar: {
        ...de.form.builder.sidebar,
        addEndingTip:
          'Füge ein neues Ende hinzu. Du kannst mehrere Enden erstellen und eine Logik implementieren, um zu bestimmen, welches die Leute sehen werden.'
      },
      compose: {
        ...de.form.builder.compose,
        question: 'Gib eine Frage ein',
        pasteLink: 'Füge hier den Link ein oder gib ihn ein'
      },
      settings: {
        ...de.form.builder.settings,
        questionType: {
          ...de.form.builder.settings.questionType,
          subHeadline:
            'Verschiedene Fragetypen haben unterschiedliche Datenstrukturen für ihre Antworten. Ein Wechsel zwischen ihnen kann dazu führen, dass einige Antworten verloren gehen.\nBitte exportiere deine Antworten, bevor du fortfährst.'
        },
        payment: {
          ...de.form.builder.settings.payment,
          subHeadline:
            '<div>Zahlungen direkt auf dein Bankkonto erhalten, bereitgestellt von Stripe.</div><div>Kostenlose HeyForm-Nutzer sammeln Zahlungen zu einem Satz von <a>5% HeyForm-Provision + Stripe-Transaktionsgebühr.</a></div><div>Um die 5% HeyForm-Provision auf Zahlungen zu entfernen, upgrade auf <button>HeyForm Premium</button>.</div>'
        },
        multipleChoice: {
          ...de.form.builder.settings.multipleChoice,
          limit: {
            ...de.form.builder.settings.multipleChoice.limit,
            description:
              'Lass das Feld leer, wenn es kein Limit geben soll. Sobald das Limit einer Option erreicht ist, kann sie bei neuen Einsendungen nicht mehr ausgewählt werden.'
          }
        },
        shortText: {
          ...de.form.builder.settings.shortText,
          publishInvalidRegex:
            'Bitte gib vor dem Veröffentlichen ein gültiges Regex-Muster für "{{title}}" ein'
        }
      },
      logic: {
        ...de.form.builder.logic,
        hiddenFields: {
          ...de.form.builder.logic.hiddenFields,
          subHeadline:
            'Versteckte Felder ermöglichen es dir, Untersuchungsobjekte zu verfolgen. Diese Felder bleiben für jeden unsichtbar, der das Formular ausfüllt, erlauben jedoch eine effiziente Sammlung und Nutzung von Daten.'
        },
        variable: {
          ...de.form.builder.logic.variable,
          subHeadline:
            'Eine Formularvariable repräsentiert einen versteckten berechneten Wert, der auf den Antworten deiner Befragten in deinem Formular basiert. Zum Beispiel kann sie verwendet werden, um die Punktzahl eines Quiz zu berechnen.'
        },
        rule: {
          ...de.form.builder.logic.rule,
          bulkEdit: {
            ...de.form.builder.logic.rule.bulkEdit,
            subHeadline:
              'Bearbeite die Logik mehrerer Fragen gleichzeitig in der Massenbearbeitung.'
          }
        },
        nextQuestion: {
          ...de.form.builder.logic.nextQuestion,
          description:
            'Diese Frage folgt, wenn keine Sprungregel zutrifft. Wähle „Nächste Frage in Formularreihenfolge“, um die normale Reihenfolge wiederherzustellen.'
        },
        branching: {
          ...de.form.builder.logic.branching,
          description:
            'Lege für jede Antwort fest, zu welcher Frage sie führt. Jede Antwort braucht ein Sprungziel. Die Frage wird zur Pflichtfrage.',
          incompatible: 'Deaktiviere die Mehrfachauswahl, um je nach Antwort zu verzweigen.',
          destinationRequired: 'Wähle ein Sprungziel für diese Antwort',
          publishError:
            '„{{title}}“ verzweigt je nach Antwort. Die Frage muss eine Pflichtfrage mit Einzelauswahl sein, und jede Antwort braucht ein Sprungziel. Öffne die Logikeinstellungen der Frage, um die Einrichtung abzuschließen.'
        }
      },
      translations: {
        ...de.form.builder.translations,
        setPrimaryLanguage: 'Lege deine Hauptsprache fest',
        importInvalid:
          'Nutze die exportierte Datei als Vorlage: zuerst die Spalte Key, dann eine Spalte pro Sprache mit Überschriften wie English (en-us), beginnend mit der Ausgangssprache.',
        emptyHeadline: 'Übersetze dein Formular',
        emptySubHeadline:
          'Füge eine Sprache hinzu und schreibe jede Übersetzung selbst oder ergänze den Rest mit „Automatisch übersetzen“. Befragte sehen eine Sprache, wenn der Formularlink mit ?lang= und ihrem Code endet, z. B. ?lang=fr.',
        outdatedTip:
          'Übersetzt aus „{{text}}“. Das Formular zeigt das Original, bis du dies aktualisierst.',
        outdatedLinksTip:
          'Die Links im Original haben sich geändert. Das Formular zeigt das Original, bis du dies aktualisierst.'
      }
    },
    suspend: {
      ...de.form.suspend,
      subHeadline:
        'Wenn du Fragen zur Aussetzung hast, klicke auf die Schaltfläche unten, um uns zu kontaktieren.',
      contactUs: 'Kontaktiere uns'
    },
    template: {
      ...de.form.template,
      emptyDescription:
        'Du kannst ein Formular aus einer JSON-Datei importieren oder zurückgehen und mit einem leeren Formular beginnen.',
      loadError:
        'Die Vorlagen konnten nicht geladen werden. Öffne dieses Fenster erneut, um es noch einmal zu versuchen.',
      importError: 'Das Formular konnte nicht importiert werden. Prüfe das JSON-Format.',
      invalidJson: 'Ungültiges JSON-Format. Prüfe deine Datei.',
      fileReadError: 'Die Datei konnte nicht gelesen werden. Versuche es erneut.'
    }
  },
  apiAccess: {
    ...de.apiAccess,
    description: 'Weitere Informationen findest du in der <a>REST-API-Dokumentation</a>.',
    allHint: 'Umfasst alle Arbeitsbereiche, denen du jetzt oder künftig angehörst.',
    selectedHint: 'Wähle mindestens einen Arbeitsbereich aus, dem du angehörst.',
    noWorkspaces: 'Du gehörst noch keinem Arbeitsbereich an.',
    permissionAvailability:
      'Du kannst nur Berechtigungen auswählen, die du in allen ausgewählten Arbeitsbereichen hast.',
    createError:
      'Der API-Schlüssel konnte nicht erstellt werden. Prüfe das Ablaufdatum und den Zugriff auf die Arbeitsbereiche und versuche es erneut.',
    copyHint: 'Kopiere den Schlüssel jetzt. Er wird nur dieses eine Mal angezeigt.',
    empty: 'Du hast noch keine API-Schlüssel.',
    editError:
      'Die Zugriffseinstellungen konnten nicht gespeichert werden. Prüfe deine Berechtigungen in den Arbeitsbereichen und versuche es erneut.'
  },
  user: {
    ...de.user,
    subHeadline: 'Änderungen an den Kontoeinstellungen gelten für alle deine Arbeitsbereiche.',
    avatar: {
      ...de.user.avatar,
      subHeadline:
        'Gravatar wird standardmäßig als dein HeyForm-Avatar verwendet. Hier kannst du deinen benutzerdefinierten Avatar hochladen.'
    },
    name: 'Dein Name',
    managedBy:
      'Wird von {{provider}} verwaltet. Änderungen dort werden bei deiner nächsten Anmeldung übernommen.',
    email: {
      ...de.user.email,
      subHeadline: 'Wir senden dir eine E-Mail mit einem 6-stelligen Bestätigungscode.',
      code: {
        ...de.user.email.code,
        label: 'Gib den an <strong>{{email}}</strong> gesendeten Code ein.'
      }
    },
    password: {
      ...de.user.password,
      subHeadline: 'Wir senden dir eine E-Mail mit einem 6-stelligen Bestätigungscode.'
    },
    deletion: {
      ...de.user.deletion,
      subHeadline:
        'Dein Konto und alle Arbeitsbereiche, deren alleiniger Inhaber du bist, werden dauerhaft gelöscht.',
      tip: 'Dieser Vorgang kann nicht rückgängig gemacht werden. Arbeitsbereiche, deren alleiniger Inhaber du bist, werden samt Formularen und Einsendungen gelöscht. Aus allen anderen Arbeitsbereichen wirst du entfernt.',
      code: {
        ...de.user.deletion.code,
        label: 'Gib den Löschcode ein, der an <strong>{{email}}</strong> gesendet wurde.'
      },
      scheduled: {
        ...de.user.deletion.scheduled,
        title: 'Dein Konto ist zur Löschung vorgesehen',
        description:
          'Alle deine Kontodaten, einschließlich aber nicht beschränkt auf Arbeitsbereiche, Projekte, Formulare und Einreichungen, werden innerhalb von {{remainingTime}} Stunden nach dem Löschantrag dauerhaft gelöscht.\nFalls dies irrtümlich geschah, kannst du die Löschung deines Kontos unten abbrechen.'
      }
    }
  },
  template: {
    ...de.template,
    use: {
      ...de.template.use,
      createWorkspace: 'Erstelle einen Arbeitsbereich',
      createProject: 'Erstelle ein Projekt'
    }
  }
} satisfies typeof de
