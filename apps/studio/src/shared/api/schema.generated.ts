export interface paths {
  "/projects/{id}/images": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "multipart/form-data": {
            /** Format: binary */
            file: string;
          };
        };
      };
      responses: {
        /** @description Сохранённое изображение */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              path: string;
            };
          };
        };
        /** @description Недопустимый файл */
        400: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект не открыт */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Путь assets занят */
        409: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Превышен размер для загрузки */
        413: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Ошибка сохранения */
        500: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/explorer": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Папка открыта */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              opened: boolean;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект не открыт */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Ошибка запуска Проводника */
        500: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проводник доступен в Windows */
        501: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/watch": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Поток событий ready при подключении и changed при изменении файлов проекта */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "text/event-stream": string;
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
        /** @description Проект не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/templates": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Шаблоны новых проектов */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              templates: {
                /** @enum {string} */
                id:
                  | "starter"
                  | "bold-signal"
                  | "light-leak-cinema"
                  | "glitch-title"
                  | "liquid-hero"
                  | "editorial-chart"
                  | "swiss-grid"
                  | "bold-poster"
                  | "text-cursor"
                  | "logo-outro"
                  | "lesson-player"
                  | "title"
                  | "explainer"
                  | "figures";
                name: string;
                description: string;
                duration: number;
                fields: {
                  id: string;
                  label: string;
                  /** @enum {string} */
                  kind: "text" | "series";
                  defaultValue: string;
                  maxLength: number;
                  scene?: number;
                  startTime?: number;
                }[];
                supportsLogo: boolean;
                previewUrls: {
                  "9:16": string;
                  "16:9": string;
                };
                posterUrls: {
                  "9:16": string;
                  "16:9": string;
                };
              }[];
            };
          };
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/templates/{id}/preview": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query: {
          format: "9:16" | "16:9";
          config?: string;
        };
        header?: never;
        path: {
          id:
            | "starter"
            | "bold-signal"
            | "light-leak-cinema"
            | "glitch-title"
            | "liquid-hero"
            | "editorial-chart"
            | "swiss-grid"
            | "bold-poster"
            | "text-cursor"
            | "logo-outro"
            | "lesson-player"
            | "title"
            | "explainer"
            | "figures";
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description HTML предпросмотра шаблона */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "text/html": string;
          };
        };
        /** @description Шаблон или формат недоступен */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "text/plain": string;
          };
        };
        /** @description Не удалось применить значения шаблона */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/variant": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Основной ролик после удаления варианта */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              projectId: string;
              name: string;
              folder: string;
              files: string[];
              revision: string;
              previewUrl: string;
              variant?: {
                name: string;
                projectFolder: string;
                projectName: string;
              };
            };
          };
        };
        /** @description Неверное название варианта */
        400: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант уже существует или папка недоступна */
        409: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Ошибки композиции */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Ошибка файловой системы */
        500: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    options?: never;
    head?: never;
    patch: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            name: string;
          };
        };
      };
      responses: {
        /** @description Название варианта */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              name: string;
              variant: {
                name: string;
                projectFolder: string;
                projectName: string;
              };
            };
          };
        };
        /** @description Неверное название варианта */
        400: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант уже существует или папка недоступна */
        409: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Ошибки композиции */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Ошибка файловой системы */
        500: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    trace?: never;
  };
  "/projects/{id}/variants": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Варианты проекта */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              variants: {
                name: string;
                folder: string;
                format?: string;
              }[];
            };
          };
        };
        /** @description Неверное название варианта */
        400: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант уже существует или папка недоступна */
        409: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Ошибки композиции */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Ошибка файловой системы */
        500: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            name: string;
            /** @enum {string} */
            mode: "new" | "duplicate";
            /** @enum {string} */
            format?: "9:16" | "16:9";
            /** @enum {string} */
            template?:
              | "starter"
              | "bold-signal"
              | "light-leak-cinema"
              | "glitch-title"
              | "liquid-hero"
              | "editorial-chart"
              | "swiss-grid"
              | "bold-poster"
              | "text-cursor"
              | "logo-outro"
              | "lesson-player"
              | "title"
              | "explainer"
              | "figures";
            templateConfig?: {
              /** @enum {string} */
              motion?: "stagger" | "mask-reveal" | "draw-line" | "push-in" | "rise";
              values?: {
                [key: string]: string;
              };
              logo?: {
                folder: string;
                /** Format: uuid */
                collectionId: string;
                /** Format: uuid */
                assetId: string;
                version: string;
              };
            };
          };
        };
      };
      responses: {
        /** @description Открытый вариант проекта */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              projectId: string;
              name: string;
              folder: string;
              files: string[];
              revision: string;
              previewUrl: string;
              variant?: {
                name: string;
                projectFolder: string;
                projectName: string;
              };
            };
          };
        };
        /** @description Неверное название варианта */
        400: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант уже существует или папка недоступна */
        409: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Ошибки композиции */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Ошибка файловой системы */
        500: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/preview/{projectId}/{revision}/player-ready": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          projectId: string;
          revision: string;
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            /** @enum {string} */
            mode: "html";
            loadMs: number;
          };
        };
      };
      responses: {
        /** @description Замер готовности плеера записан */
        204: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
        /** @description Некорректный замер */
        400: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Ревизия не найдена */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/open": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            folder: string;
            /** @description Перечитать существующий проект без создания файлов. */
            refreshOnly?: boolean;
            /**
             * @description Формат начальной композиции для пустой папки. По умолчанию 9:16.
             * @enum {string}
             */
            format?: "9:16" | "16:9";
            /** @enum {string} */
            template?:
              | "starter"
              | "bold-signal"
              | "light-leak-cinema"
              | "glitch-title"
              | "liquid-hero"
              | "editorial-chart"
              | "swiss-grid"
              | "bold-poster"
              | "text-cursor"
              | "logo-outro"
              | "lesson-player"
              | "title"
              | "explainer"
              | "figures";
            templateConfig?: {
              /** @enum {string} */
              motion?: "stagger" | "mask-reveal" | "draw-line" | "push-in" | "rise";
              values?: {
                [key: string]: string;
              };
              logo?: {
                folder: string;
                /** Format: uuid */
                collectionId: string;
                /** Format: uuid */
                assetId: string;
                version: string;
              };
            };
          };
        };
      };
      responses: {
        /** @description Открытый проект */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              projectId: string;
              name: string;
              folder: string;
              files: string[];
              revision: string;
              previewUrl: string;
              variant?: {
                name: string;
                projectFolder: string;
                projectName: string;
              };
            };
          };
        };
        /** @description Неверный путь */
        400: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Папка не найдена */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Папка не содержит композицию */
        409: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Ошибки композиции */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Ошибка файловой системы */
        500: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/pick-folder": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Выбранная папка или отмена диалога */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              folder: string | null;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Диалог уже открыт */
        409: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Ошибка открытия диалога */
        500: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Системный диалог поддерживается в Windows */
        501: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/preview/{projectId}/{revision}/{file}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: {
          /** @description Вернуть исходный index.html как текст. */
          source?: "1";
        };
        header?: never;
        path: {
          projectId: string;
          revision: string;
          /** @description Путь файла внутри ревизии, включая вложенные папки. */
          file: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description HTML композиции или вложенный файл */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "text/html": string;
            "text/plain": string;
            "*/*": string;
          };
        };
        /** @description Файл не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/exports": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            projectId: string;
            revision: string;
          };
        };
      };
      responses: {
        /** @description Состояние экспорта */
        202: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              id: string;
              /** @enum {string} */
              status: "queued" | "running" | "ready" | "failed";
              message?: string;
              downloadUrl?: string;
            };
          };
        };
        /** @description Экспорт недоступен */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Экспорт недоступен */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/exports/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Состояние экспорта */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              id: string;
              /** @enum {string} */
              status: "queued" | "running" | "ready" | "failed";
              message?: string;
              downloadUrl?: string;
            };
          };
        };
        /** @description Экспорт недоступен */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/exports/{id}/download": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Готовый MP4 */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "video/mp4": string;
          };
        };
        /** @description Готовый экспорт отсутствует */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/brief/{field}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
          field: "scenario" | "design" | "narration";
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Документ проекта */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              text: string;
              version: string;
            };
          };
        };
        /** @description Не удалось прочитать или сохранить документ */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Не удалось прочитать или сохранить документ */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    put: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
          field: "scenario" | "design" | "narration";
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            text: string;
            version: string;
          };
        };
      };
      responses: {
        /** @description Документ проекта */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              text: string;
              version: string;
            };
          };
        };
        /** @description Не удалось прочитать или сохранить документ */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Не удалось прочитать или сохранить документ */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Не удалось прочитать или сохранить документ */
        409: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Не удалось прочитать или сохранить документ */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/timeline/{revision}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          revision: string;
          id: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Таймлайн ревизии */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              elements: ({
                id: string;
                type: string;
                name: string;
                startTime: number;
                duration: number;
                zIndex: number;
                playbackStart?: number;
                playbackRate?: number;
                content?: string;
                hidden?: boolean;
              } & {
                [key: string]: unknown;
              })[];
              duration: number;
              motion?: (
                | {
                    /** @enum {string} */
                    kind: "preset";
                    scene: string;
                    /** @enum {string|null} */
                    effect: "stagger" | "mask-reveal" | "draw-line" | "push-in" | "rise" | null;
                    duration?: number;
                    /** @enum {string} */
                    easing?: "linear" | "smooth" | "ease-out";
                  }
                | {
                    /** @enum {string} */
                    kind: "transition";
                    scene: string;
                    from: string;
                    /** @enum {string|null} */
                    effect:
                      "crossfade" | "push" | "diagonal-wipe" | "zoom-blur" | "light-leak" | null;
                    duration?: number;
                    /** @enum {string} */
                    easing?: "linear" | "smooth" | "ease-out";
                  }
              )[];
            };
          };
        };
        /** @description Ревизия не найдена */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Таймлайн недоступен */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/timeline": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json":
            | {
                revision: string;
                changes: (
                  | {
                      id: string;
                      startTime: number;
                      duration: number;
                      content?: string;
                      trackIndex?: number;
                      playbackStart?: number;
                    }
                  | {
                      id: string;
                      hidden: boolean;
                    }
                )[];
              }
            | {
                revision: string;
                id: string;
                startTime: number;
                duration: number;
                content?: string;
                trackIndex?: number;
                playbackStart?: number;
              }
            | {
                revision: string;
                id: string;
                hidden: boolean;
              };
        };
      };
      responses: {
        /** @description Проект после монтажа */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              projectId: string;
              name: string;
              folder: string;
              files: string[];
              revision: string;
              previewUrl: string;
              variant?: {
                name: string;
                projectFolder: string;
                projectName: string;
              };
            };
          };
        };
        /** @description Недопустимая правка */
        400: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект или клип не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Конфликт редакций */
        409: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Правка не применена */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/scenes/{revision}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          revision: string;
          id: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Границы сцен ревизии */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              id: string;
              startTime: number;
              duration: number;
            }[];
          };
        };
        /** @description Ревизия не найдена */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Список сцен недоступен */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/motion": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Каталог анимации */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              effects: {
                id: string;
                /** @enum {string} */
                kind: "preset" | "transition";
                name: string;
                description: string;
                duration: number;
              }[];
            };
          };
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/motion": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            revision: string;
            preview?: boolean;
            change:
              | {
                  /** @enum {string} */
                  kind: "preset";
                  scene: string;
                  /** @enum {string|null} */
                  effect: "stagger" | "mask-reveal" | "draw-line" | "push-in" | "rise" | null;
                  duration?: number;
                  /** @enum {string} */
                  easing?: "linear" | "smooth" | "ease-out";
                }
              | {
                  /** @enum {string} */
                  kind: "transition";
                  scene: string;
                  from: string;
                  /** @enum {string|null} */
                  effect:
                    "crossfade" | "push" | "diagonal-wipe" | "zoom-blur" | "light-leak" | null;
                  duration?: number;
                  /** @enum {string} */
                  easing?: "linear" | "smooth" | "ease-out";
                };
          };
        };
      };
      responses: {
        /** @description Превью или сохранённая композиция */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              projectId: string;
              name: string;
              folder: string;
              files: string[];
              revision: string;
              previewUrl: string;
              variant?: {
                name: string;
                projectFolder: string;
                projectName: string;
              };
            };
          };
        };
        /** @description Недопустимые параметры анимации */
        400: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Конфликт редакций */
        409: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Анимация недоступна */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/canvas": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            revision: string;
            target: {
              id?: string;
              hfId?: string;
            };
            change: {
              text?: string;
              color?: string;
              offset?: {
                x: number;
                y: number;
              };
              size?: {
                width: number;
                height: number;
              };
              fontSize?: number;
            };
          };
        };
      };
      responses: {
        /** @description Проект после правки кадра */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              projectId: string;
              name: string;
              folder: string;
              files: string[];
              revision: string;
              previewUrl: string;
              variant?: {
                name: string;
                projectFolder: string;
                projectName: string;
              };
            };
          };
        };
        /** @description Недопустимая правка */
        400: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Требуется локальная студия */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Элемент не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Исходник изменился */
        409: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Правка не применена */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    trace?: never;
  };
  "/narration/settings/pronunciation": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Словарь произношения */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["NarrationDictionary"];
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция озвучки недоступна */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    put: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": components["schemas"]["NarrationDictionary"];
        };
      };
      responses: {
        /** @description Словарь произношения */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["NarrationDictionary"];
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция озвучки недоступна */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/narration/settings/pronunciation": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Словарь произношения */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["NarrationDictionary"];
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция озвучки недоступна */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    put: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": components["schemas"]["NarrationDictionary"];
        };
      };
      responses: {
        /** @description Словарь произношения */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["NarrationDictionary"];
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция озвучки недоступна */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/narration/fragments": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Фрагменты и сохранённые дубли */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["NarrationFragments"];
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция озвучки недоступна */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/narration/fragments/assemble": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": components["schemas"]["NarrationJobInput"];
        };
      };
      responses: {
        /** @description Текущая операция озвучки */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["NarrationJob"];
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция озвучки недоступна */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/narration/fragments/{fragment}/takes": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
          fragment: string;
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": components["schemas"]["NarrationTakeInput"];
        };
      };
      responses: {
        /** @description Текущая операция озвучки */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["NarrationJob"];
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция озвучки недоступна */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/narration/fragments/{fragment}/selection": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
          fragment: string;
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            /** Format: uuid */
            take: string;
          };
        };
      };
      responses: {
        /** @description Фрагменты и сохранённые дубли */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["NarrationFragments"];
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция озвучки недоступна */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/narration/fragments/{fragment}/takes/{take}/audio": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
          fragment: string;
          take: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Дубль фрагмента */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "audio/wav": string;
            "audio/mpeg": string;
          };
        };
        /** @description Дубль фрагмента */
        206: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "audio/wav": string;
            "audio/mpeg": string;
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Диапазон вне записи */
        416: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
        /** @description Операция озвучки недоступна */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/narration/jobs/plan": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": components["schemas"]["NarrationJobInput"];
        };
      };
      responses: {
        /** @description Оценка озвучки */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["NarrationPlan"];
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция озвучки недоступна */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/narration/jobs": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Записи озвучки варианта */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["NarrationJobs"];
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция озвучки недоступна */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": components["schemas"]["NarrationJobInput"];
        };
      };
      responses: {
        /** @description Текущая сборка */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["NarrationJob"];
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция озвучки недоступна */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/narration/jobs/{job}/{action}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
          job: string;
          action: "cancel" | "resume" | "apply";
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            allowPauseRecognition?: boolean;
            allowTimingRecognition?: boolean;
            approvedSpeed?: number;
            allowUncertain?: boolean;
          };
        };
      };
      responses: {
        /** @description Состояние записи */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["NarrationJob"];
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция озвучки недоступна */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/narration/jobs/{job}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
          job: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Запись удалена */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              /** @enum {boolean} */
              deleted: true;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция озвучки недоступна */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/narration/jobs/{job}/audio": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
          job: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Запись озвучки */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "audio/wav": string;
          };
        };
        /** @description Запись озвучки */
        206: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "audio/wav": string;
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Диапазон вне записи */
        416: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
        /** @description Операция озвучки недоступна */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/narration/settings/storage": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Размеры хранилища озвучки */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["NarrationStorage"];
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция озвучки недоступна */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    put?: never;
    post?: never;
    delete: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Размеры хранилища озвучки */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["NarrationStorage"];
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция озвучки недоступна */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/narration/settings/samples": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Сохранённые образцы */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              samples: {
                provider: string;
                model: string;
                voice: string;
                instructions?: string;
                text: string;
                id: string;
                audioBase64: string;
                /** @enum {string} */
                audioMime: "audio/mpeg" | "audio/wav";
              }[];
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Не удалось прочитать образцы */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/narration/settings": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Настройки озвучки */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["NarrationSettings"];
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Настройки озвучки недоступны */
        500: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    put: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            model: string;
            voice: string;
            instructions?: string;
            /** @enum {string} */
            provider: "routerai" | "polza" | "gemini";
            apiKey?: string;
            removeKey?: boolean;
          };
        };
      };
      responses: {
        /** @description Настройки озвучки */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["NarrationSettings"];
          };
        };
        /** @description Недопустимые настройки озвучки */
        400: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Не удалось обновить ключ озвучки */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Настройки озвучки недоступны */
        500: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/narration/settings": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Озвучка варианта */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["VariantNarration"];
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Настройки озвучки варианта недоступны */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    put: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json":
            | {
                /** @enum {string} */
                mode: "inherit";
              }
            | {
                /** @enum {string} */
                mode: "custom";
                settings?: {
                  model: string;
                  voice: string;
                  instructions?: string;
                  /** @enum {string} */
                  provider: "routerai" | "polza" | "gemini";
                };
              };
        };
      };
      responses: {
        /** @description Озвучка варианта */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["VariantNarration"];
          };
        };
        /** @description Недопустимые настройки озвучки */
        400: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант занят */
        409: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Настройки озвучки варианта недоступны */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/narration/settings/check": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            model: string;
            voice: string;
            instructions?: string;
            /** @enum {string} */
            provider: "routerai" | "polza" | "gemini";
            apiKey?: string;
            includeAudio?: boolean;
          };
        };
      };
      responses: {
        /** @description Результат проверки с аудио при запросе предпрослушивания */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              model: string;
              voice: string;
              /** @enum {string} */
              verification?: "connection" | "synthesis";
              audioBase64?: string;
              /** @enum {string} */
              audioMime?: "audio/mpeg" | "audio/wav";
            };
          };
        };
        /** @description Недопустимые настройки озвучки */
        400: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проверка озвучки не прошла */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/narration/settings/sample": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            model: string;
            voice: string;
            instructions?: string;
            /** @enum {string} */
            provider: "routerai" | "polza" | "gemini";
            apiKey?: string;
            text?: string;
            allowSynthesis?: boolean;
          };
        };
      };
      responses: {
        /** @description Образец голоса или запрос согласия на синтез */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["NarrationSample"];
          };
        };
        /** @description Недопустимые параметры образца */
        400: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Не удалось воспроизвести образец */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/narration/settings/catalog": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            /** @enum {string} */
            provider: "routerai" | "polza" | "gemini";
          };
        };
      };
      responses: {
        /** @description Настройки озвучки */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": components["schemas"]["NarrationSettings"];
          };
        };
        /** @description Недопустимый провайдер озвучки */
        400: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Настройки озвучки недоступны */
        500: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/narration/retry-timing": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Проект с озвучкой */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              projectId: string;
              name: string;
              folder: string;
              files: string[];
              revision: string;
              previewUrl: string;
              variant?: {
                name: string;
                projectFolder: string;
                projectName: string;
              };
            };
          };
        };
        /** @description Недопустимый хронометраж или аудиофайл */
        400: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант занят */
        409: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Не удалось завершить озвучку */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/narration/synthesize": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: {
          duration?: number;
        };
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Проект с озвучкой */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              projectId: string;
              name: string;
              folder: string;
              files: string[];
              revision: string;
              previewUrl: string;
              variant?: {
                name: string;
                projectFolder: string;
                projectName: string;
              };
            };
          };
        };
        /** @description Недопустимый хронометраж или аудиофайл */
        400: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант занят */
        409: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Не удалось завершить озвучку */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/narration/import": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: {
          duration?: number;
        };
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "multipart/form-data": {
            /** Format: binary */
            file: string;
          };
        };
      };
      responses: {
        /** @description Проект с озвучкой */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              projectId: string;
              name: string;
              folder: string;
              files: string[];
              revision: string;
              previewUrl: string;
              variant?: {
                name: string;
                projectFolder: string;
                projectName: string;
              };
            };
          };
        };
        /** @description Недопустимый хронометраж или аудиофайл */
        400: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант занят */
        409: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Запись превышает 50 МБ */
        413: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Не удалось завершить озвучку */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/narration/pending": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Сохранённая запись */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              pending: {
                file: string;
                duration: number;
                message: string;
                /** Format: uuid */
                jobId?: string;
                recognitionProviders?: string[];
              } | null;
              canTranscribe: boolean;
              hasTranscript: boolean;
              recognitionProviders?: string[];
              source?: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Не удалось завершить озвучку */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/narration/transcribe": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            /** @enum {string} */
            mode: "text" | "words";
            allowRecognition?: boolean;
          };
        };
      };
      responses: {
        /** @description Распознанная речь */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              text: string;
              words?: {
                word: string;
                start: number;
                end: number;
              }[];
              discrepancies?: {
                /** @enum {string} */
                kind: "missing" | "repeated" | "number";
                start: number;
                expected?: string;
                actual?: string;
                fragmentId?: string;
              }[];
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Не удалось завершить озвучку */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/library/open": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            folder: string;
          };
        };
      };
      responses: {
        /** @description Библиотека */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              folder: string;
              collections: {
                /** Format: uuid */
                id: string;
                name: string;
                assets: {
                  /** Format: uuid */
                  id: string;
                  filename: string;
                  /** @enum {string} */
                  kind: "style" | "image" | "audio" | "settings";
                  version: string;
                }[];
              }[];
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция библиотеки не выполнена */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/library/create": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            folder: string;
            name: string;
          };
        };
      };
      responses: {
        /** @description Созданная коллекция */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              /** Format: uuid */
              id: string;
              name: string;
              assets: {
                /** Format: uuid */
                id: string;
                filename: string;
                /** @enum {string} */
                kind: "style" | "image" | "audio" | "settings";
                version: string;
              }[];
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция библиотеки не выполнена */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/library/apply": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            folder: string;
            projectId: string;
            /** Format: uuid */
            collectionId: string;
            /** Format: uuid */
            assetId: string;
          };
        };
      };
      responses: {
        /** @description Копия материала в проекте */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              asset: {
                /** Format: uuid */
                id: string;
                filename: string;
                /** @enum {string} */
                kind: "style" | "image" | "audio" | "settings";
                version: string;
              };
              path: string;
              project: {
                projectId: string;
                name: string;
                folder: string;
                files: string[];
                revision: string;
                previewUrl: string;
                variant?: {
                  name: string;
                  projectFolder: string;
                  projectName: string;
                };
              };
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция библиотеки не выполнена */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/library/upload": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody: {
        content: {
          "multipart/form-data": {
            folder: string;
            /** Format: uuid */
            collectionId: string;
            /** @enum {string} */
            kind: "style" | "image" | "audio" | "settings";
            /** Format: uuid */
            replaceId?: string;
            /** Format: binary */
            file: string;
          };
        };
      };
      responses: {
        /** @description Версия материала */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              /** Format: uuid */
              id: string;
              filename: string;
              /** @enum {string} */
              kind: "style" | "image" | "audio" | "settings";
              version: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция библиотеки не выполнена */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/chat/codex/interactive-media/{mediaId}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
          mediaId: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Снимок изображения, изолированный HTML или образец голоса */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/octet-stream": string;
          };
        };
        /** @description Снимок недоступен */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/chat/codex/interactive-materials": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            libraryFolder?: string;
            asset?: string;
          };
        };
      };
      responses: {
        /** @description Список материалов или выбранное изображение */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              assets: {
                value: string;
                label: string;
                /** @enum {string} */
                source: "variant" | "library";
              }[];
              libraryUnavailable?: boolean;
            };
            "application/octet-stream": string;
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Вариант недоступен */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Материал недоступен */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/chat/{engine}/images/{imageId}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
          engine: "codex" | "claude";
          imageId: string;
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Изображение из истории чата */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "image/png": string;
            "image/jpeg": string;
            "image/webp": string;
            "image/gif": string;
          };
        };
        /** @description Проект или агент не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/chat/{engine}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: {
          /** @description Курсор истории чата. Пустая строка запрашивает начальный снимок. */
          since?: string;
        };
        header?: {
          "if-none-match"?: string;
        };
        path: {
          id: string;
          engine: "codex" | "claude";
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Состояние чата и изменения истории */
        200: {
          headers: {
            ETag?: string;
            [name: string]: unknown;
          };
          content: {
            "application/json":
              | {
                  messages?: (
                    | {
                        id: string;
                        /** @enum {string} */
                        role: "author" | "agent";
                        text: string;
                        turn?: string;
                        createdAt?: number;
                        attachmentNames?: string[];
                        interactive?: components["schemas"]["InteractiveChatMessage"];
                        attachments?: {
                          name: string;
                          imageId?: string;
                        }[];
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "tool";
                        name: string;
                        /** @enum {string} */
                        status: "running" | "settled" | "failed";
                        input?: unknown;
                        result?: {
                          text: string;
                          isError: boolean;
                          truncated?: boolean;
                          totalChars?: number;
                        };
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "result";
                        failed: boolean;
                        durationMs: number;
                        totalCostUsd: number;
                      }
                  )[];
                  running: boolean;
                  available: boolean;
                  canInterrupt?: boolean;
                  streamingText?: string;
                  contextUsage?: {
                    totalTokens: number;
                    maxTokens: number;
                    model?: string;
                  };
                  issue?: string;
                  reload?: string;
                  exportId?: string;
                  permission?: {
                    id: string;
                    name: string;
                    description?: string;
                  };
                  question?: {
                    id: string;
                    expiresAt?: number;
                    questions: {
                      question: string;
                      header?: string;
                      options: {
                        label: string;
                        description?: string;
                      }[];
                      multiSelect?: boolean;
                    }[];
                  };
                  subagents?: {
                    id: string;
                    turn: string;
                    name?: string;
                    task?: string;
                    /** @enum {string} */
                    status: "running" | "done" | "failed" | "unknown";
                    result?: string;
                  }[];
                  undo?: string;
                  cursor: string;
                  changes?: (
                    | {
                        index: number;
                        entry:
                          | {
                              id: string;
                              /** @enum {string} */
                              role: "author" | "agent";
                              text: string;
                              turn?: string;
                              createdAt?: number;
                              attachmentNames?: string[];
                              interactive?: components["schemas"]["InteractiveChatMessage"];
                              attachments?: {
                                name: string;
                                imageId?: string;
                              }[];
                            }
                          | {
                              id: string;
                              /** @enum {string} */
                              kind: "tool";
                              name: string;
                              /** @enum {string} */
                              status: "running" | "settled" | "failed";
                              input?: unknown;
                              result?: {
                                text: string;
                                isError: boolean;
                                truncated?: boolean;
                                totalChars?: number;
                              };
                            }
                          | {
                              id: string;
                              /** @enum {string} */
                              kind: "result";
                              failed: boolean;
                              durationMs: number;
                              totalCostUsd: number;
                            };
                      }
                    | {
                        index: number;
                        /** @enum {string} */
                        status: "running" | "settled" | "failed";
                        result?: {
                          text: string;
                          isError: boolean;
                          truncated?: boolean;
                          totalChars?: number;
                        };
                      }
                  )[];
                }
              | {
                  messages: (
                    | {
                        id: string;
                        /** @enum {string} */
                        role: "author" | "agent";
                        text: string;
                        turn?: string;
                        createdAt?: number;
                        attachmentNames?: string[];
                        interactive?: components["schemas"]["InteractiveChatMessage"];
                        attachments?: {
                          name: string;
                          imageId?: string;
                        }[];
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "tool";
                        name: string;
                        /** @enum {string} */
                        status: "running" | "settled" | "failed";
                        input?: unknown;
                        result?: {
                          text: string;
                          isError: boolean;
                          truncated?: boolean;
                          totalChars?: number;
                        };
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "result";
                        failed: boolean;
                        durationMs: number;
                        totalCostUsd: number;
                      }
                  )[];
                  running: boolean;
                  available: boolean;
                  canInterrupt?: boolean;
                  streamingText?: string;
                  contextUsage?: {
                    totalTokens: number;
                    maxTokens: number;
                    model?: string;
                  };
                  issue?: string;
                  reload?: string;
                  exportId?: string;
                  permission?: {
                    id: string;
                    name: string;
                    description?: string;
                  };
                  question?: {
                    id: string;
                    expiresAt?: number;
                    questions: {
                      question: string;
                      header?: string;
                      options: {
                        label: string;
                        description?: string;
                      }[];
                      multiSelect?: boolean;
                    }[];
                  };
                  subagents?: {
                    id: string;
                    turn: string;
                    name?: string;
                    task?: string;
                    /** @enum {string} */
                    status: "running" | "done" | "failed" | "unknown";
                    result?: string;
                  }[];
                  undo?: string;
                };
          };
        };
        /** @description Состояние чата и история не изменились */
        304: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
        /** @description Проект или агент не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/chat/{engine}/send": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: {
          /** @description Курсор истории чата. Пустая строка запрашивает начальный снимок. */
          since?: string;
        };
        header?: never;
        path: {
          id: string;
          engine: "codex" | "claude";
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            /** Format: uuid */
            messageId?: string;
            text: string;
            render?: boolean;
            /** @enum {string} */
            operation?: "edit" | "narrate" | "export" | "narrate-and-export";
            scene?: {
              id: string;
              revision: string;
            };
            duration?: number;
            model?: string;
            reasoningEffort?: string | null;
            publish?: {
              folder: string;
              /** Format: uuid */
              collectionId: string;
              file: string;
              /** @enum {string} */
              kind: "style" | "image" | "audio" | "settings";
              /** Format: uuid */
              replaceId?: string;
            };
          };
          "multipart/form-data": {
            /** @description JSON с параметрами отправки */
            payload: string;
            files?: string[];
          };
        };
      };
      responses: {
        /** @description Запрос принят */
        202: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json":
              | {
                  messages?: (
                    | {
                        id: string;
                        /** @enum {string} */
                        role: "author" | "agent";
                        text: string;
                        turn?: string;
                        createdAt?: number;
                        attachmentNames?: string[];
                        interactive?: components["schemas"]["InteractiveChatMessage"];
                        attachments?: {
                          name: string;
                          imageId?: string;
                        }[];
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "tool";
                        name: string;
                        /** @enum {string} */
                        status: "running" | "settled" | "failed";
                        input?: unknown;
                        result?: {
                          text: string;
                          isError: boolean;
                          truncated?: boolean;
                          totalChars?: number;
                        };
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "result";
                        failed: boolean;
                        durationMs: number;
                        totalCostUsd: number;
                      }
                  )[];
                  running: boolean;
                  available: boolean;
                  canInterrupt?: boolean;
                  streamingText?: string;
                  contextUsage?: {
                    totalTokens: number;
                    maxTokens: number;
                    model?: string;
                  };
                  issue?: string;
                  reload?: string;
                  exportId?: string;
                  permission?: {
                    id: string;
                    name: string;
                    description?: string;
                  };
                  question?: {
                    id: string;
                    expiresAt?: number;
                    questions: {
                      question: string;
                      header?: string;
                      options: {
                        label: string;
                        description?: string;
                      }[];
                      multiSelect?: boolean;
                    }[];
                  };
                  subagents?: {
                    id: string;
                    turn: string;
                    name?: string;
                    task?: string;
                    /** @enum {string} */
                    status: "running" | "done" | "failed" | "unknown";
                    result?: string;
                  }[];
                  undo?: string;
                  cursor: string;
                  changes?: (
                    | {
                        index: number;
                        entry:
                          | {
                              id: string;
                              /** @enum {string} */
                              role: "author" | "agent";
                              text: string;
                              turn?: string;
                              createdAt?: number;
                              attachmentNames?: string[];
                              interactive?: components["schemas"]["InteractiveChatMessage"];
                              attachments?: {
                                name: string;
                                imageId?: string;
                              }[];
                            }
                          | {
                              id: string;
                              /** @enum {string} */
                              kind: "tool";
                              name: string;
                              /** @enum {string} */
                              status: "running" | "settled" | "failed";
                              input?: unknown;
                              result?: {
                                text: string;
                                isError: boolean;
                                truncated?: boolean;
                                totalChars?: number;
                              };
                            }
                          | {
                              id: string;
                              /** @enum {string} */
                              kind: "result";
                              failed: boolean;
                              durationMs: number;
                              totalCostUsd: number;
                            };
                      }
                    | {
                        index: number;
                        /** @enum {string} */
                        status: "running" | "settled" | "failed";
                        result?: {
                          text: string;
                          isError: boolean;
                          truncated?: boolean;
                          totalChars?: number;
                        };
                      }
                  )[];
                }
              | {
                  messages: (
                    | {
                        id: string;
                        /** @enum {string} */
                        role: "author" | "agent";
                        text: string;
                        turn?: string;
                        createdAt?: number;
                        attachmentNames?: string[];
                        interactive?: components["schemas"]["InteractiveChatMessage"];
                        attachments?: {
                          name: string;
                          imageId?: string;
                        }[];
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "tool";
                        name: string;
                        /** @enum {string} */
                        status: "running" | "settled" | "failed";
                        input?: unknown;
                        result?: {
                          text: string;
                          isError: boolean;
                          truncated?: boolean;
                          totalChars?: number;
                        };
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "result";
                        failed: boolean;
                        durationMs: number;
                        totalCostUsd: number;
                      }
                  )[];
                  running: boolean;
                  available: boolean;
                  canInterrupt?: boolean;
                  streamingText?: string;
                  contextUsage?: {
                    totalTokens: number;
                    maxTokens: number;
                    model?: string;
                  };
                  issue?: string;
                  reload?: string;
                  exportId?: string;
                  permission?: {
                    id: string;
                    name: string;
                    description?: string;
                  };
                  question?: {
                    id: string;
                    expiresAt?: number;
                    questions: {
                      question: string;
                      header?: string;
                      options: {
                        label: string;
                        description?: string;
                      }[];
                      multiSelect?: boolean;
                    }[];
                  };
                  subagents?: {
                    id: string;
                    turn: string;
                    name?: string;
                    task?: string;
                    /** @enum {string} */
                    status: "running" | "done" | "failed" | "unknown";
                    result?: string;
                  }[];
                  undo?: string;
                };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект или агент не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
        /** @description Требуется установка агента или вход */
        409: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Превышен допустимый размер вложений */
        413: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция чата не выполнена */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/chat/{engine}/options": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
          engine: "codex" | "claude";
        };
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Доступные модели агента */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              models: {
                value: string;
                displayName: string;
                reasoningEfforts?: string[];
              }[];
              model?: string;
              contextUsage?: {
                totalTokens: number;
                maxTokens: number;
                model?: string;
              };
              clearContext?: boolean;
              compactContext?: boolean;
              reasoningEffort?: string;
              reasoningEfforts: string[];
              accepts: string[];
              skills: {
                name: string;
                description?: string;
              }[];
            };
          };
        };
        /** @description Проект или агент не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
        /** @description Требуется установка агента или вход */
        409: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Настройки WorkerDeck недоступны */
        503: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/chat/{engine}/permission": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
          engine: "codex" | "claude";
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            permission: string;
            allow: boolean;
          };
        };
      };
      responses: {
        /** @description Ответ на запрос разрешения */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              /** @enum {boolean} */
              ok: true;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект или агент не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
        /** @description Операция чата не выполнена */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/chat/{engine}/question": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
          engine: "codex" | "claude";
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            requestId: string;
            answers?: string[][];
          };
        };
      };
      responses: {
        /** @description Ответ на уточнение Codex */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              /** @enum {boolean} */
              ok: true;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект или агент не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
        /** @description Операция чата не выполнена */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/chat/{engine}/interrupt": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
          engine: "codex" | "claude";
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": Record<string, never>;
        };
      };
      responses: {
        /** @description Остановка запроса */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              /** @enum {boolean} */
              ok: true;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект или агент не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
        /** @description Операция чата не выполнена */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/chat/{engine}/clear": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
          engine: "codex" | "claude";
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": Record<string, never>;
        };
      };
      responses: {
        /** @description Новый контекст Codex */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              messages: (
                | {
                    id: string;
                    /** @enum {string} */
                    role: "author" | "agent";
                    text: string;
                    turn?: string;
                    createdAt?: number;
                    attachmentNames?: string[];
                    interactive?: components["schemas"]["InteractiveChatMessage"];
                    attachments?: {
                      name: string;
                      imageId?: string;
                    }[];
                  }
                | {
                    id: string;
                    /** @enum {string} */
                    kind: "tool";
                    name: string;
                    /** @enum {string} */
                    status: "running" | "settled" | "failed";
                    input?: unknown;
                    result?: {
                      text: string;
                      isError: boolean;
                      truncated?: boolean;
                      totalChars?: number;
                    };
                  }
                | {
                    id: string;
                    /** @enum {string} */
                    kind: "result";
                    failed: boolean;
                    durationMs: number;
                    totalCostUsd: number;
                  }
              )[];
              running: boolean;
              available: boolean;
              canInterrupt?: boolean;
              streamingText?: string;
              contextUsage?: {
                totalTokens: number;
                maxTokens: number;
                model?: string;
              };
              issue?: string;
              reload?: string;
              exportId?: string;
              permission?: {
                id: string;
                name: string;
                description?: string;
              };
              question?: {
                id: string;
                expiresAt?: number;
                questions: {
                  question: string;
                  header?: string;
                  options: {
                    label: string;
                    description?: string;
                  }[];
                  multiSelect?: boolean;
                }[];
              };
              subagents?: {
                id: string;
                turn: string;
                name?: string;
                task?: string;
                /** @enum {string} */
                status: "running" | "done" | "failed" | "unknown";
                result?: string;
              }[];
              undo?: string;
            };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект или агент не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
        /** @description Операция чата не выполнена */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/chat/{engine}/compact": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: {
          /** @description Курсор истории чата. Пустая строка запрашивает начальный снимок. */
          since?: string;
        };
        header?: never;
        path: {
          id: string;
          engine: "codex" | "claude";
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            /** Format: uuid */
            messageId?: string;
          };
        };
      };
      responses: {
        /** @description Сжатие контекста Codex запущено */
        202: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json":
              | {
                  messages?: (
                    | {
                        id: string;
                        /** @enum {string} */
                        role: "author" | "agent";
                        text: string;
                        turn?: string;
                        createdAt?: number;
                        attachmentNames?: string[];
                        interactive?: components["schemas"]["InteractiveChatMessage"];
                        attachments?: {
                          name: string;
                          imageId?: string;
                        }[];
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "tool";
                        name: string;
                        /** @enum {string} */
                        status: "running" | "settled" | "failed";
                        input?: unknown;
                        result?: {
                          text: string;
                          isError: boolean;
                          truncated?: boolean;
                          totalChars?: number;
                        };
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "result";
                        failed: boolean;
                        durationMs: number;
                        totalCostUsd: number;
                      }
                  )[];
                  running: boolean;
                  available: boolean;
                  canInterrupt?: boolean;
                  streamingText?: string;
                  contextUsage?: {
                    totalTokens: number;
                    maxTokens: number;
                    model?: string;
                  };
                  issue?: string;
                  reload?: string;
                  exportId?: string;
                  permission?: {
                    id: string;
                    name: string;
                    description?: string;
                  };
                  question?: {
                    id: string;
                    expiresAt?: number;
                    questions: {
                      question: string;
                      header?: string;
                      options: {
                        label: string;
                        description?: string;
                      }[];
                      multiSelect?: boolean;
                    }[];
                  };
                  subagents?: {
                    id: string;
                    turn: string;
                    name?: string;
                    task?: string;
                    /** @enum {string} */
                    status: "running" | "done" | "failed" | "unknown";
                    result?: string;
                  }[];
                  undo?: string;
                  cursor: string;
                  changes?: (
                    | {
                        index: number;
                        entry:
                          | {
                              id: string;
                              /** @enum {string} */
                              role: "author" | "agent";
                              text: string;
                              turn?: string;
                              createdAt?: number;
                              attachmentNames?: string[];
                              interactive?: components["schemas"]["InteractiveChatMessage"];
                              attachments?: {
                                name: string;
                                imageId?: string;
                              }[];
                            }
                          | {
                              id: string;
                              /** @enum {string} */
                              kind: "tool";
                              name: string;
                              /** @enum {string} */
                              status: "running" | "settled" | "failed";
                              input?: unknown;
                              result?: {
                                text: string;
                                isError: boolean;
                                truncated?: boolean;
                                totalChars?: number;
                              };
                            }
                          | {
                              id: string;
                              /** @enum {string} */
                              kind: "result";
                              failed: boolean;
                              durationMs: number;
                              totalCostUsd: number;
                            };
                      }
                    | {
                        index: number;
                        /** @enum {string} */
                        status: "running" | "settled" | "failed";
                        result?: {
                          text: string;
                          isError: boolean;
                          truncated?: boolean;
                          totalChars?: number;
                        };
                      }
                  )[];
                }
              | {
                  messages: (
                    | {
                        id: string;
                        /** @enum {string} */
                        role: "author" | "agent";
                        text: string;
                        turn?: string;
                        createdAt?: number;
                        attachmentNames?: string[];
                        interactive?: components["schemas"]["InteractiveChatMessage"];
                        attachments?: {
                          name: string;
                          imageId?: string;
                        }[];
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "tool";
                        name: string;
                        /** @enum {string} */
                        status: "running" | "settled" | "failed";
                        input?: unknown;
                        result?: {
                          text: string;
                          isError: boolean;
                          truncated?: boolean;
                          totalChars?: number;
                        };
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "result";
                        failed: boolean;
                        durationMs: number;
                        totalCostUsd: number;
                      }
                  )[];
                  running: boolean;
                  available: boolean;
                  canInterrupt?: boolean;
                  streamingText?: string;
                  contextUsage?: {
                    totalTokens: number;
                    maxTokens: number;
                    model?: string;
                  };
                  issue?: string;
                  reload?: string;
                  exportId?: string;
                  permission?: {
                    id: string;
                    name: string;
                    description?: string;
                  };
                  question?: {
                    id: string;
                    expiresAt?: number;
                    questions: {
                      question: string;
                      header?: string;
                      options: {
                        label: string;
                        description?: string;
                      }[];
                      multiSelect?: boolean;
                    }[];
                  };
                  subagents?: {
                    id: string;
                    turn: string;
                    name?: string;
                    task?: string;
                    /** @enum {string} */
                    status: "running" | "done" | "failed" | "unknown";
                    result?: string;
                  }[];
                  undo?: string;
                };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект или агент не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
        /** @description Операция чата не выполнена */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/chat/{engine}/interactive": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: {
          /** @description Курсор истории чата. Пустая строка запрашивает начальный снимок. */
          since?: string;
        };
        header?: never;
        path: {
          id: string;
          engine: "codex" | "claude";
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            /** Format: uuid */
            messageId: string;
            action: string;
            values:
              | components["schemas"]["InteractiveChoiceValues"]
              | components["schemas"]["InteractiveAnimationValues"]
              | components["schemas"]["InteractiveReviewValues"]
              | components["schemas"]["InteractiveStoryboardValues"];
            libraryFolder?: string;
            shownText?: string;
            /** Format: uuid */
            submissionId?: string;
          };
        };
      };
      responses: {
        /** @description Ответ на карточку принят */
        202: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json":
              | {
                  messages?: (
                    | {
                        id: string;
                        /** @enum {string} */
                        role: "author" | "agent";
                        text: string;
                        turn?: string;
                        createdAt?: number;
                        attachmentNames?: string[];
                        interactive?: components["schemas"]["InteractiveChatMessage"];
                        attachments?: {
                          name: string;
                          imageId?: string;
                        }[];
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "tool";
                        name: string;
                        /** @enum {string} */
                        status: "running" | "settled" | "failed";
                        input?: unknown;
                        result?: {
                          text: string;
                          isError: boolean;
                          truncated?: boolean;
                          totalChars?: number;
                        };
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "result";
                        failed: boolean;
                        durationMs: number;
                        totalCostUsd: number;
                      }
                  )[];
                  running: boolean;
                  available: boolean;
                  canInterrupt?: boolean;
                  streamingText?: string;
                  contextUsage?: {
                    totalTokens: number;
                    maxTokens: number;
                    model?: string;
                  };
                  issue?: string;
                  reload?: string;
                  exportId?: string;
                  permission?: {
                    id: string;
                    name: string;
                    description?: string;
                  };
                  question?: {
                    id: string;
                    expiresAt?: number;
                    questions: {
                      question: string;
                      header?: string;
                      options: {
                        label: string;
                        description?: string;
                      }[];
                      multiSelect?: boolean;
                    }[];
                  };
                  subagents?: {
                    id: string;
                    turn: string;
                    name?: string;
                    task?: string;
                    /** @enum {string} */
                    status: "running" | "done" | "failed" | "unknown";
                    result?: string;
                  }[];
                  undo?: string;
                  cursor: string;
                  changes?: (
                    | {
                        index: number;
                        entry:
                          | {
                              id: string;
                              /** @enum {string} */
                              role: "author" | "agent";
                              text: string;
                              turn?: string;
                              createdAt?: number;
                              attachmentNames?: string[];
                              interactive?: components["schemas"]["InteractiveChatMessage"];
                              attachments?: {
                                name: string;
                                imageId?: string;
                              }[];
                            }
                          | {
                              id: string;
                              /** @enum {string} */
                              kind: "tool";
                              name: string;
                              /** @enum {string} */
                              status: "running" | "settled" | "failed";
                              input?: unknown;
                              result?: {
                                text: string;
                                isError: boolean;
                                truncated?: boolean;
                                totalChars?: number;
                              };
                            }
                          | {
                              id: string;
                              /** @enum {string} */
                              kind: "result";
                              failed: boolean;
                              durationMs: number;
                              totalCostUsd: number;
                            };
                      }
                    | {
                        index: number;
                        /** @enum {string} */
                        status: "running" | "settled" | "failed";
                        result?: {
                          text: string;
                          isError: boolean;
                          truncated?: boolean;
                          totalChars?: number;
                        };
                      }
                  )[];
                }
              | {
                  messages: (
                    | {
                        id: string;
                        /** @enum {string} */
                        role: "author" | "agent";
                        text: string;
                        turn?: string;
                        createdAt?: number;
                        attachmentNames?: string[];
                        interactive?: components["schemas"]["InteractiveChatMessage"];
                        attachments?: {
                          name: string;
                          imageId?: string;
                        }[];
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "tool";
                        name: string;
                        /** @enum {string} */
                        status: "running" | "settled" | "failed";
                        input?: unknown;
                        result?: {
                          text: string;
                          isError: boolean;
                          truncated?: boolean;
                          totalChars?: number;
                        };
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "result";
                        failed: boolean;
                        durationMs: number;
                        totalCostUsd: number;
                      }
                  )[];
                  running: boolean;
                  available: boolean;
                  canInterrupt?: boolean;
                  streamingText?: string;
                  contextUsage?: {
                    totalTokens: number;
                    maxTokens: number;
                    model?: string;
                  };
                  issue?: string;
                  reload?: string;
                  exportId?: string;
                  permission?: {
                    id: string;
                    name: string;
                    description?: string;
                  };
                  question?: {
                    id: string;
                    expiresAt?: number;
                    questions: {
                      question: string;
                      header?: string;
                      options: {
                        label: string;
                        description?: string;
                      }[];
                      multiSelect?: boolean;
                    }[];
                  };
                  subagents?: {
                    id: string;
                    turn: string;
                    name?: string;
                    task?: string;
                    /** @enum {string} */
                    status: "running" | "done" | "failed" | "unknown";
                    result?: string;
                  }[];
                  undo?: string;
                };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект или агент не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
        /** @description Требуется установка агента или вход */
        409: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Превышен допустимый размер ответа */
        413: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Операция чата не выполнена */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/chat/{engine}/interactive-cancel": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: {
          /** @description Курсор истории чата. Пустая строка запрашивает начальный снимок. */
          since?: string;
        };
        header?: never;
        path: {
          id: string;
          engine: "codex" | "claude";
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            /** Format: uuid */
            messageId: string;
            /** Format: uuid */
            deliveryId: string;
          };
        };
      };
      responses: {
        /** @description Поручение удалено из очереди */
        202: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json":
              | {
                  messages?: (
                    | {
                        id: string;
                        /** @enum {string} */
                        role: "author" | "agent";
                        text: string;
                        turn?: string;
                        createdAt?: number;
                        attachmentNames?: string[];
                        interactive?: components["schemas"]["InteractiveChatMessage"];
                        attachments?: {
                          name: string;
                          imageId?: string;
                        }[];
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "tool";
                        name: string;
                        /** @enum {string} */
                        status: "running" | "settled" | "failed";
                        input?: unknown;
                        result?: {
                          text: string;
                          isError: boolean;
                          truncated?: boolean;
                          totalChars?: number;
                        };
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "result";
                        failed: boolean;
                        durationMs: number;
                        totalCostUsd: number;
                      }
                  )[];
                  running: boolean;
                  available: boolean;
                  canInterrupt?: boolean;
                  streamingText?: string;
                  contextUsage?: {
                    totalTokens: number;
                    maxTokens: number;
                    model?: string;
                  };
                  issue?: string;
                  reload?: string;
                  exportId?: string;
                  permission?: {
                    id: string;
                    name: string;
                    description?: string;
                  };
                  question?: {
                    id: string;
                    expiresAt?: number;
                    questions: {
                      question: string;
                      header?: string;
                      options: {
                        label: string;
                        description?: string;
                      }[];
                      multiSelect?: boolean;
                    }[];
                  };
                  subagents?: {
                    id: string;
                    turn: string;
                    name?: string;
                    task?: string;
                    /** @enum {string} */
                    status: "running" | "done" | "failed" | "unknown";
                    result?: string;
                  }[];
                  undo?: string;
                  cursor: string;
                  changes?: (
                    | {
                        index: number;
                        entry:
                          | {
                              id: string;
                              /** @enum {string} */
                              role: "author" | "agent";
                              text: string;
                              turn?: string;
                              createdAt?: number;
                              attachmentNames?: string[];
                              interactive?: components["schemas"]["InteractiveChatMessage"];
                              attachments?: {
                                name: string;
                                imageId?: string;
                              }[];
                            }
                          | {
                              id: string;
                              /** @enum {string} */
                              kind: "tool";
                              name: string;
                              /** @enum {string} */
                              status: "running" | "settled" | "failed";
                              input?: unknown;
                              result?: {
                                text: string;
                                isError: boolean;
                                truncated?: boolean;
                                totalChars?: number;
                              };
                            }
                          | {
                              id: string;
                              /** @enum {string} */
                              kind: "result";
                              failed: boolean;
                              durationMs: number;
                              totalCostUsd: number;
                            };
                      }
                    | {
                        index: number;
                        /** @enum {string} */
                        status: "running" | "settled" | "failed";
                        result?: {
                          text: string;
                          isError: boolean;
                          truncated?: boolean;
                          totalChars?: number;
                        };
                      }
                  )[];
                }
              | {
                  messages: (
                    | {
                        id: string;
                        /** @enum {string} */
                        role: "author" | "agent";
                        text: string;
                        turn?: string;
                        createdAt?: number;
                        attachmentNames?: string[];
                        interactive?: components["schemas"]["InteractiveChatMessage"];
                        attachments?: {
                          name: string;
                          imageId?: string;
                        }[];
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "tool";
                        name: string;
                        /** @enum {string} */
                        status: "running" | "settled" | "failed";
                        input?: unknown;
                        result?: {
                          text: string;
                          isError: boolean;
                          truncated?: boolean;
                          totalChars?: number;
                        };
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "result";
                        failed: boolean;
                        durationMs: number;
                        totalCostUsd: number;
                      }
                  )[];
                  running: boolean;
                  available: boolean;
                  canInterrupt?: boolean;
                  streamingText?: string;
                  contextUsage?: {
                    totalTokens: number;
                    maxTokens: number;
                    model?: string;
                  };
                  issue?: string;
                  reload?: string;
                  exportId?: string;
                  permission?: {
                    id: string;
                    name: string;
                    description?: string;
                  };
                  question?: {
                    id: string;
                    expiresAt?: number;
                    questions: {
                      question: string;
                      header?: string;
                      options: {
                        label: string;
                        description?: string;
                      }[];
                      multiSelect?: boolean;
                    }[];
                  };
                  subagents?: {
                    id: string;
                    turn: string;
                    name?: string;
                    task?: string;
                    /** @enum {string} */
                    status: "running" | "done" | "failed" | "unknown";
                    result?: string;
                  }[];
                  undo?: string;
                };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект или агент не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
        /** @description Операция чата не выполнена */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/chat/{engine}/interactive-close": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: {
          /** @description Курсор истории чата. Пустая строка запрашивает начальный снимок. */
          since?: string;
        };
        header?: never;
        path: {
          id: string;
          engine: "codex" | "claude";
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            /** Format: uuid */
            messageId: string;
          };
        };
      };
      responses: {
        /** @description Карточка закрыта */
        202: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json":
              | {
                  messages?: (
                    | {
                        id: string;
                        /** @enum {string} */
                        role: "author" | "agent";
                        text: string;
                        turn?: string;
                        createdAt?: number;
                        attachmentNames?: string[];
                        interactive?: components["schemas"]["InteractiveChatMessage"];
                        attachments?: {
                          name: string;
                          imageId?: string;
                        }[];
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "tool";
                        name: string;
                        /** @enum {string} */
                        status: "running" | "settled" | "failed";
                        input?: unknown;
                        result?: {
                          text: string;
                          isError: boolean;
                          truncated?: boolean;
                          totalChars?: number;
                        };
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "result";
                        failed: boolean;
                        durationMs: number;
                        totalCostUsd: number;
                      }
                  )[];
                  running: boolean;
                  available: boolean;
                  canInterrupt?: boolean;
                  streamingText?: string;
                  contextUsage?: {
                    totalTokens: number;
                    maxTokens: number;
                    model?: string;
                  };
                  issue?: string;
                  reload?: string;
                  exportId?: string;
                  permission?: {
                    id: string;
                    name: string;
                    description?: string;
                  };
                  question?: {
                    id: string;
                    expiresAt?: number;
                    questions: {
                      question: string;
                      header?: string;
                      options: {
                        label: string;
                        description?: string;
                      }[];
                      multiSelect?: boolean;
                    }[];
                  };
                  subagents?: {
                    id: string;
                    turn: string;
                    name?: string;
                    task?: string;
                    /** @enum {string} */
                    status: "running" | "done" | "failed" | "unknown";
                    result?: string;
                  }[];
                  undo?: string;
                  cursor: string;
                  changes?: (
                    | {
                        index: number;
                        entry:
                          | {
                              id: string;
                              /** @enum {string} */
                              role: "author" | "agent";
                              text: string;
                              turn?: string;
                              createdAt?: number;
                              attachmentNames?: string[];
                              interactive?: components["schemas"]["InteractiveChatMessage"];
                              attachments?: {
                                name: string;
                                imageId?: string;
                              }[];
                            }
                          | {
                              id: string;
                              /** @enum {string} */
                              kind: "tool";
                              name: string;
                              /** @enum {string} */
                              status: "running" | "settled" | "failed";
                              input?: unknown;
                              result?: {
                                text: string;
                                isError: boolean;
                                truncated?: boolean;
                                totalChars?: number;
                              };
                            }
                          | {
                              id: string;
                              /** @enum {string} */
                              kind: "result";
                              failed: boolean;
                              durationMs: number;
                              totalCostUsd: number;
                            };
                      }
                    | {
                        index: number;
                        /** @enum {string} */
                        status: "running" | "settled" | "failed";
                        result?: {
                          text: string;
                          isError: boolean;
                          truncated?: boolean;
                          totalChars?: number;
                        };
                      }
                  )[];
                }
              | {
                  messages: (
                    | {
                        id: string;
                        /** @enum {string} */
                        role: "author" | "agent";
                        text: string;
                        turn?: string;
                        createdAt?: number;
                        attachmentNames?: string[];
                        interactive?: components["schemas"]["InteractiveChatMessage"];
                        attachments?: {
                          name: string;
                          imageId?: string;
                        }[];
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "tool";
                        name: string;
                        /** @enum {string} */
                        status: "running" | "settled" | "failed";
                        input?: unknown;
                        result?: {
                          text: string;
                          isError: boolean;
                          truncated?: boolean;
                          totalChars?: number;
                        };
                      }
                    | {
                        id: string;
                        /** @enum {string} */
                        kind: "result";
                        failed: boolean;
                        durationMs: number;
                        totalCostUsd: number;
                      }
                  )[];
                  running: boolean;
                  available: boolean;
                  canInterrupt?: boolean;
                  streamingText?: string;
                  contextUsage?: {
                    totalTokens: number;
                    maxTokens: number;
                    model?: string;
                  };
                  issue?: string;
                  reload?: string;
                  exportId?: string;
                  permission?: {
                    id: string;
                    name: string;
                    description?: string;
                  };
                  question?: {
                    id: string;
                    expiresAt?: number;
                    questions: {
                      question: string;
                      header?: string;
                      options: {
                        label: string;
                        description?: string;
                      }[];
                      multiSelect?: boolean;
                    }[];
                  };
                  subagents?: {
                    id: string;
                    turn: string;
                    name?: string;
                    task?: string;
                    /** @enum {string} */
                    status: "running" | "done" | "failed" | "unknown";
                    result?: string;
                  }[];
                  undo?: string;
                };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект или агент не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
        /** @description Операция чата не выполнена */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/projects/{id}/chat/{engine}/undo": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path: {
          id: string;
          engine: "codex" | "claude";
        };
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            /** Format: uuid */
            turn: string;
            force: boolean;
          };
        };
      };
      responses: {
        /** @description Результат отмены */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json":
              | {
                  project: {
                    projectId: string;
                    name: string;
                    folder: string;
                    files: string[];
                    revision: string;
                    previewUrl: string;
                    variant?: {
                      name: string;
                      projectFolder: string;
                      projectName: string;
                    };
                  };
                }
              | {
                  conflicts: string[];
                };
          };
        };
        /** @description Запрос не из локальной студии */
        403: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
        /** @description Проект или агент не найден */
        404: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
        /** @description Операция чата не выполнена */
        422: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              message: string;
            };
          };
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/desktop/update": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Доступное обновление настольного Bestgen */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json":
              | {
                  /** @enum {string} */
                  status: "disabled";
                }
              | {
                  /** @enum {string} */
                  status: "current";
                  currentVersion: string;
                }
              | {
                  /** @enum {string} */
                  status: "unavailable";
                  currentVersion: string;
                }
              | {
                  /** @enum {string} */
                  status: "available";
                  currentVersion: string;
                  version: string;
                  downloadUrl: string;
                };
          };
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/health": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody?: never;
      responses: {
        /** @description Локальный API Bestgen доступен */
        200: {
          headers: {
            [name: string]: unknown;
          };
          content: {
            "application/json": {
              /** @enum {string} */
              status: "ok";
            };
          };
        };
      };
    };
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
}
export type webhooks = Record<string, never>;
export interface components {
  schemas: {
    NarrationDictionary: {
      entries: {
        word: string;
        pronunciation: string;
      }[];
    };
    NarrationFragments: {
      fragments: {
        id: string;
        text: string;
        synthesisText: string;
        /** @enum {string} */
        status: "ready" | "changed" | "missing";
        /** Format: uuid */
        activeTake?: string;
        start?: number;
        end?: number;
        duration?: number;
        takes: components["schemas"]["NarrationTake"][];
      }[];
    };
    NarrationTake: {
      model: string;
      voice: string;
      instructions?: string;
      /** @enum {string} */
      provider: "routerai" | "polza" | "gemini";
      /** Format: uuid */
      id: string;
      text: string;
      duration: number;
      /** Format: date-time */
      createdAt: string;
      compatible: boolean;
      settingsMatch: boolean;
      /** @enum {string} */
      extension: "wav" | "mp3";
      dialogue?: {
        speakers: [
          {
            id: string;
            voice: string;
          },
          {
            id: string;
            voice: string;
          },
        ];
        lines: {
          speaker: string;
          text: string;
          instructions?: string;
        }[];
      };
    };
    NarrationJob: {
      /** Format: uuid */
      id: string;
      /** @enum {string} */
      kind?: "clip";
      fragment?: string;
      /** @enum {string} */
      status:
        | "queued"
        | "synthesizing"
        | "assembling"
        | "publishing"
        | "completed"
        | "stale"
        | "cancelled"
        | "failed"
        | "uncertain";
      createdAt: string;
      totalFragments: number;
      readyFragments: number;
      duration: number;
      hasAudio: boolean;
      message?: string;
      speed?: number;
      targetDuration?: number;
      fit?: {
        requiredSpeed: number;
        limit: number;
        targetDuration: number;
      };
      pauseIssue?: {
        message: string;
        canRecognize: boolean;
      };
      timingIssue?: {
        message: string;
        canRecognize: boolean;
      };
      recognitionProviders?: string[];
      deletionBlocked?: string;
      cancelling?: boolean;
    };
    NarrationJobInput: {
      allowPauseRecognition?: boolean;
      allowTimingRecognition?: boolean;
      approvedSpeed?: number;
      duration?: number;
      speed?: number;
      force?: boolean;
      fingerprint?: string;
    };
    NarrationTakeInput: {
      /** @enum {string} */
      mode: "reuse" | "new";
      /** Format: uuid */
      originalTake?: string;
    };
    NarrationPlan: {
      characters: number;
      totalFragments: number;
      readyFragments: number;
      newFragments: number;
      fingerprint: string;
    };
    NarrationJobs: {
      jobs: components["schemas"]["NarrationJob"][];
      /** Format: uuid */
      active?: string;
    };
    NarrationStorage: {
      samplesBytes: number;
      intermediateBytes: number;
    };
    NarrationSettings: {
      /** @enum {string} */
      provider: "routerai" | "polza" | "gemini";
      providers: {
        routerai: {
          model: string;
          voice: string;
          instructions?: string;
          hasKey: boolean;
          label: string;
          defaultModel: string;
          /** @enum {string} */
          catalogStatus: "built-in" | "available" | "unavailable";
          models: {
            id: string;
            label: string;
            /** @enum {string} */
            source: "built-in" | "api";
            voices: {
              id: string;
              label: string;
              description?: string;
            }[];
            defaultVoice?: string;
            capabilities: {
              parameters: string[];
              maxTextLength?: number;
              instructions: boolean;
              dialogue: boolean;
              audioTags: boolean;
              transcription: boolean;
            };
          }[];
          replacementModel?: string;
          replacementVoice?: string;
          /** @enum {string} */
          keySource: "local" | "environment" | "none";
        };
        polza: {
          model: string;
          voice: string;
          instructions?: string;
          hasKey: boolean;
          label: string;
          defaultModel: string;
          /** @enum {string} */
          catalogStatus: "built-in" | "available" | "unavailable";
          models: {
            id: string;
            label: string;
            /** @enum {string} */
            source: "built-in" | "api";
            voices: {
              id: string;
              label: string;
              description?: string;
            }[];
            defaultVoice?: string;
            capabilities: {
              parameters: string[];
              maxTextLength?: number;
              instructions: boolean;
              dialogue: boolean;
              audioTags: boolean;
              transcription: boolean;
            };
          }[];
          replacementModel?: string;
          replacementVoice?: string;
          /** @enum {string} */
          keySource: "local" | "environment" | "none";
        };
        gemini: {
          model: string;
          voice: string;
          instructions?: string;
          hasKey: boolean;
          label: string;
          defaultModel: string;
          /** @enum {string} */
          catalogStatus: "built-in" | "available" | "unavailable";
          models: {
            id: string;
            label: string;
            /** @enum {string} */
            source: "built-in" | "api";
            voices: {
              id: string;
              label: string;
              description?: string;
            }[];
            defaultVoice?: string;
            capabilities: {
              parameters: string[];
              maxTextLength?: number;
              instructions: boolean;
              dialogue: boolean;
              audioTags: boolean;
              transcription: boolean;
            };
          }[];
          replacementModel?: string;
          replacementVoice?: string;
          /** @enum {string} */
          keySource: "local" | "environment" | "none";
        };
      };
    };
    VariantNarration: {
      /** @enum {string} */
      mode: "inherit" | "custom";
      effective: {
        model: string;
        voice: string;
        instructions?: string;
        /** @enum {string} */
        provider: "routerai" | "polza" | "gemini";
        hasKey: boolean;
      };
      recording?: {
        model?: string;
        voice?: string;
        instructions?: string;
        /** @enum {string} */
        provider?: "routerai" | "polza" | "gemini";
        duration: number;
        settingsChanged: boolean;
      };
    };
    NarrationSample:
      | {
          model: string;
          voice: string;
          /** @enum {string} */
          status: "confirmation-required";
        }
      | {
          model: string;
          voice: string;
          /** @enum {string} */
          status: "ready";
          cached: boolean;
          audioBase64: string;
          /** @enum {string} */
          audioMime: "audio/mpeg" | "audio/wav";
        };
    InteractiveChatMessage: {
      surfaceId: string;
      closed?: boolean;
      delivery?: {
        /** Format: uuid */
        id: string;
        /** @enum {string} */
        status: "queued" | "sending" | "unknown" | "failed";
        text: string;
      };
      session: {
        sessionId: string;
        conversation: number;
      };
      originSession?: {
        sessionId: string;
        conversation: number;
      };
      /** @description Сообщения от агента к рендереру по протоколу A2UI v1.0. */
      messages: {
        [key: string]: unknown;
      }[];
      response?:
        | components["schemas"]["InteractiveChoiceValues"]
        | components["schemas"]["InteractiveAnimationValues"]
        | components["schemas"]["InteractiveReviewValues"]
        | components["schemas"]["InteractiveStoryboardValues"];
      responseAction?: string;
      responseAssetLabel?: string;
      scenes?: {
        id: string;
        name: string;
        position: number;
      }[];
      snapshots?: {
        [key: string]:
          | {
              mediaId: string;
              /** @enum {string} */
              kind: "image" | "html" | "audio";
            }
          | {
              /** @enum {boolean} */
              unavailable: true;
            };
      };
    };
    InteractiveChoiceValues: {
      choice: string;
      comment: string;
      color?: string;
      asset?: string;
    };
    InteractiveAnimationValues: {
      duration: number;
      /** @enum {string} */
      direction: "left" | "right" | "up" | "down";
      smooth: boolean;
    };
    InteractiveReviewValues: {
      approved: {
        [key: string]: boolean;
      };
    };
    InteractiveStoryboardValues: {
      sceneId: string;
      comment: string;
    };
  };
  responses: never;
  parameters: never;
  requestBodies: never;
  headers: never;
  pathItems: never;
}
export type $defs = Record<string, never>;
export type operations = Record<string, never>;
