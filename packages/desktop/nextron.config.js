const path = require('path')

module.exports = {
    // // specify an alternate main src directory, defaults to 'main'
    // mainSrcDir: 'main',
    // // specify an alternate renderer src directory, defaults to 'renderer'
    // rendererSrcDir: 'renderer',
  
    // main process' webpack config
    webpack: (config, env) => {
        config.entry.background = './main/application.ts'
        config.entry.preload = './main/preload.ts'
        // nextron >= 10.4 limits ts-loader to the main dir; main also imports ./shared
        for (const rule of config.module.rules) {
            if (rule.use && String(rule.use.loader).includes('ts-loader')) {
                rule.include = [path.join(__dirname, 'main'), path.join(__dirname, 'shared')]
            }
        }
        config.module.rules.push({
            test: /\.node$/,
            loader: "node-loader",
        })
        return config;
    },

    // webpack: (defaultConfig, env) => Object.assign(defaultConfig, {
    //     entry: {
    //       background: './main/application.ts',
    //     },
    //     module: {
    //         rules: [...(defaultConfig.module.rules ? defaultConfig.module.rules : []), {
    //             test: /\.node$/,
    //             loader: "node-loader",
    //         }]
    //     }
    //   }),
  };