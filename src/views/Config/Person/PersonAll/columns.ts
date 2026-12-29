import type { IPersonConfig } from '@/types/storeType'
import i18n from '@/locales/i18n'
import { isJoiningPerson } from '@/store/personConfig'

interface IColumnsProps {
    handleDeletePerson: (row: IPersonConfig) => void
    handleToggleJoin: (row: IPersonConfig) => void
}
export function tableColumns(props: IColumnsProps) {
    return [
        {
            label: i18n.global.t('data.number'),
            props: 'uid',
        },
        {
            label: i18n.global.t('data.name'),
            props: 'name',
        },
        {
            label: i18n.global.t('data.department'),
            props: 'department',
        },
        {
            label: i18n.global.t('data.avatar'),
            props: 'avatar',
            formatValue(row: any) {
                return row.avatar ? `<img src="${row.avatar}" alt="avatar" style="width: 50px; height: 50px;"/>` : '-'
            },
        },
        {
            label: i18n.global.t('data.identity'),
            props: 'identity',
        },
        {
            label: i18n.global.t('data.isWin'),
            props: 'isWin',
            formatValue(row: IPersonConfig) {
                return row.isWin ? i18n.global.t('data.yes') : i18n.global.t('data.no')
            },
        },
        {
            // 是否参与抽奖：缺省（undefined）视为参与，只有显式 false 才是不参与
            label: i18n.global.t('data.isJoin'),
            props: 'isJoin',
            formatValue(row: IPersonConfig) {
                return isJoiningPerson(row) ? i18n.global.t('data.yes') : i18n.global.t('data.no')
            },
        },
        {
            label: i18n.global.t('data.operation'),
            actions: [
                {
                    // 动态文案与样式：参与中 → 移入不参与抽奖；不参与 → 移回抽奖名单
                    label: (row: IPersonConfig) => (isJoiningPerson(row) ? i18n.global.t('data.moveToNotJoin') : i18n.global.t('data.moveToJoin')),
                    type: (row: IPersonConfig) => (isJoiningPerson(row) ? 'btn-warning' : 'btn-success'),
                    onClick: (row: IPersonConfig) => {
                        props.handleToggleJoin(row)
                    },
                },
                {
                    label: i18n.global.t('data.delete'),
                    type: 'btn-error',
                    onClick: (row: IPersonConfig) => {
                        props.handleDeletePerson(row)
                    },
                },
            ],
        },
    ]
}
