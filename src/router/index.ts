import { createRouter, createWebHashHistory, createWebHistory } from 'vue-router'
import Layout from '@/layout/index.vue'
import i18n from '@/locales/i18n'
import { ROUTE_BASE } from '@/utils/appBase'
import Home from '@/views/Home/index.vue'

/**
 * 路由基础路径，与 vite.config.ts 中的 base 保持一致（解析逻辑见 @/utils/appBase）：
 *   - 默认 /log-lottery（原项目部署路径，也是 Tauri / file 模式的固定路径）
 *   - 部署到 jh620026/log 这类 GitHub Pages 项目站点时，由 VITE_BASE 覆盖为 /log
 */

export const configRoutes = {
    path: `${ROUTE_BASE}/config`,
    name: 'Config',
    component: () => import('@/views/Config/index.vue'),
    children: [
        {
            path: '',
            redirect: `${ROUTE_BASE}/config/person`,
        },
        {
            path: `${ROUTE_BASE}/config/person`,
            name: 'PersonConfig',
            component: () => import('@/views/Config/Person/index.vue'),
            meta: {
                title: i18n.global.t('sidebar.personConfiguration'),
                icon: 'person',
            },
            children: [
                {
                    path: '',
                    redirect: `${ROUTE_BASE}/config/person/all`,
                },
                {
                    path: `${ROUTE_BASE}/config/person/all`,
                    name: 'AllPersonConfig',
                    component: () => import('@/views/Config/Person/PersonAll/index.vue'),
                    meta: {
                        title: i18n.global.t('sidebar.personList'),
                        icon: 'all',
                    },
                },
                {
                    path: `${ROUTE_BASE}/config/person/already`,
                    name: 'AlreadyPerson',
                    component: () => import('@/views/Config/Person/PersonAlready/index.vue'),
                    meta: {
                        title: i18n.global.t('sidebar.winnerList'),
                        icon: 'already',
                    },
                },
                {
                    path: `${ROUTE_BASE}/config/person/notJoin`,
                    name: 'NotJoinPerson',
                    component: () => import('@/views/Config/Person/PersonNotJoin/index.vue'),
                    meta: {
                        title: i18n.global.t('sidebar.notJoinPersonList'),
                        icon: 'already',
                    },
                },
                // {
                //     path:'other',
                //     name:'OtherPersonConfig',
                //     component:()=>import('@/views/Config/Person/OtherPersonConfig.vue'),
                //     meta:{
                //         title:'其他配置',
                //         icon:'other'
                //     }
                // }
            ],
        },
        {
            path: `${ROUTE_BASE}/config/prize`,
            name: 'PrizeConfig',
            component: () => import('@/views/Config/Prize/PrizeConfig.vue'),
            meta: {
                title: i18n.global.t('sidebar.prizeConfiguration'),
                icon: 'prize',
            },
        },
        {
            path: `${ROUTE_BASE}/config/global`,
            name: 'GlobalConfig',
            redirect: `${ROUTE_BASE}/config/global/all`,
            meta: {
                title: i18n.global.t('sidebar.globalSetting'),
                icon: 'global',
            },
            children: [
                {
                    path: `${ROUTE_BASE}/config/global/face`,
                    name: 'FaceConfig',
                    component: () => import('@/views/Config/Global/FaceConfig/index.vue'),
                    meta: {
                        title: i18n.global.t('sidebar.viewSetting'),
                        icon: 'face',
                    },
                },
                {
                    path: `${ROUTE_BASE}/config/global/image`,
                    name: 'ImageConfig',
                    component: () => import('@/views/Config/Global/ImageConfig/index.vue'),
                    meta: {
                        title: i18n.global.t('sidebar.imagesManagement'),
                        icon: 'image',
                    },
                },
                {
                    path: `${ROUTE_BASE}/config/global/music`,
                    name: 'MusicConfig',
                    component: () => import('@/views/Config/Global/MusicConfig/index.vue'),
                    meta: {
                        title: i18n.global.t('sidebar.musicManagement'),
                        icon: 'music',
                    },
                },
            ],
        },
        {
            path: `${ROUTE_BASE}/config/server`,
            name: 'Server',
            component: () => import('@/views/Config/Server/index.vue'),
            meta: {
                hidden: import.meta.env.VITE_ENABLE_WEBSOCKET !== 'true',
                title: i18n.global.t('sidebar.server'),
                icon: 'server',
            },
        },
        {
            path: `${ROUTE_BASE}/config/data-manager`,
            name: 'DataManager',
            component: () => import('@/views/Config/DataManager/index.vue'),
            meta: {
                title: i18n.global.t('sidebar.dataManager'),
                icon: 'data',
            },
        },
        {
            path: `${ROUTE_BASE}/config/designated`,
            name: 'DesignatedWinners',
            component: () => import('@/views/Config/Designated/index.vue'),
            meta: {
                title: i18n.global.t('sidebar.designatedWinners'),
                icon: 'designated',
            },
        },
        {
            path: `${ROUTE_BASE}/config/readme`,
            name: 'Readme',
            component: () => import('@/views/Config/Readme/index.vue'),
            meta: {
                title: i18n.global.t('sidebar.operatingInstructions'),
                icon: 'readme',
            },
        },
    ],
}
const routes = [
    {
        path: '/',
        redirect: ROUTE_BASE,
    },
    {
        path: ROUTE_BASE,
        component: Layout,
        redirect: `${ROUTE_BASE}/home`,
        children: [
            {
                path: `${ROUTE_BASE}/home`,
                name: 'Home',
                component: Home,
            },
            {
                path: `${ROUTE_BASE}/demo`,
                name: 'Demo',
                component: () => import('@/views/Demo/index.vue'),
            },
            {
                path: `${ROUTE_BASE}/mobile`,
                name: 'Mobile',
                meta: {
                    isMobile: true,
                },
                component: () => import('@/views/Mobile/index.vue'),
            },
            configRoutes,
        ],
    },
]
const envMode = import.meta.env.MODE
const router = createRouter({
    // 读取环境变量
    history: (envMode === 'file' || import.meta.env.TAURI_PLATFORM) ? createWebHashHistory() : createWebHistory(),
    routes,
})

export default router
