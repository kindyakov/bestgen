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
            /**
             * @description Формат начальной композиции для пустой папки. По умолчанию 9:16.
             * @enum {string}
             */
            format?: "9:16" | "16:9";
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
        query?: never;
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
              } & {
                [key: string]: unknown;
              })[];
              duration: number;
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
                changes: {
                  id: string;
                  startTime: number;
                  duration: number;
                  content?: string;
                  trackIndex?: number;
                  playbackStart?: number;
                }[];
              }
            | {
                revision: string;
                id: string;
                startTime: number;
                duration: number;
                content?: string;
                trackIndex?: number;
                playbackStart?: number;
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
        /** @description Озвучка не подключена */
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
        /** @description Озвучка не подключена */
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
  "/projects/{id}/chat/{engine}": {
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
        /** @description Состояние чата */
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
                    attachmentNames?: string[];
                  }
                | {
                    id: string;
                    /** @enum {string} */
                    kind: "tool";
                    name: string;
                    /** @enum {string} */
                    status: "running" | "settled" | "failed";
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
              issue?: string;
              reload?: string;
              exportId?: string;
              permission?: {
                id: string;
                name: string;
                description?: string;
              };
              undo?: string;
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
            text: string;
            render?: boolean;
            /** @enum {string} */
            operation?: "edit" | "narrate" | "export" | "narrate-and-export";
            duration?: number;
            model?: string;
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
            "application/json": {
              messages: (
                | {
                    id: string;
                    /** @enum {string} */
                    role: "author" | "agent";
                    text: string;
                    turn?: string;
                    attachmentNames?: string[];
                  }
                | {
                    id: string;
                    /** @enum {string} */
                    kind: "tool";
                    name: string;
                    /** @enum {string} */
                    status: "running" | "settled" | "failed";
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
              issue?: string;
              reload?: string;
              exportId?: string;
              permission?: {
                id: string;
                name: string;
                description?: string;
              };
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
        /** @description Claude Code требует локального входа */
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
              }[];
              model?: string;
              accepts: string[];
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
        /** @description Claude Code требует локального входа */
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
  schemas: never;
  responses: never;
  parameters: never;
  requestBodies: never;
  headers: never;
  pathItems: never;
}
export type $defs = Record<string, never>;
export type operations = Record<string, never>;
